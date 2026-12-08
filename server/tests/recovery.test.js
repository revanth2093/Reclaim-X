import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Report } from '../src/models/Report.js';
import { submitClaim, reviewClaimAsFinder } from '../src/services/claim.service.js';
import { issuePickupCodeForClaimant, redeemPickupCode } from '../src/agents/recovery.agent.js';

describe('Atomic Custody & Single-Use Recovery', () => {
  let studentA;
  let studentB;
  let finder;
  let admin;

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_IN_MEMORY_DB = 'true';
    process.env.JWT_SECRET = 'test_jwt_secret_1234567890abcdef';
    process.env.HMAC_SECRET = 'test_hmac_secret_1234567890abcdef';
    await connectDb('');

    const hash = await bcrypt.hash('Test@123', 8);
    [studentA, studentB, finder, admin] = await User.create([
      { email: 'ra@niat.edu', passwordHash: hash, name: 'RA', role: 'student', campusId: 'niat-main' },
      { email: 'rb@niat.edu', passwordHash: hash, name: 'RB', role: 'student', campusId: 'niat-main' },
      { email: 'rf@niat.edu', passwordHash: hash, name: 'RF', role: 'student', campusId: 'niat-main' },
      { email: 'radmin@niat.edu', passwordHash: hash, name: 'RAdmin', role: 'admin', campusId: 'niat-main' },
    ]);
  });

  after(async () => {
    await disconnectDb();
  });

  it('revokes unredeemed approval & pickup code when a new competing claim arrives', async () => {
    const found = await Report.create({
      type: 'FOUND',
      userId: finder._id,
      campusId: 'niat-main',
      category: 'accessories',
      title: 'Brass Flask',
      description: 'Found at Library',
      occurredAt: new Date(),
      location: 'NIAT Central Library',
      privateEvidence: { hiddenMarks: 'A.V. etched on base', serialOrIdentifierHint: 'KN-204' },
    });

    const c1 = await submitClaim({
      user: studentA,
      data: {
        foundReportId: found._id.toString(),
        distinguishingDetails: 'A.V. etched on base',
        serialHint: 'KN-204',
      },
    });

    const approved = await reviewClaimAsFinder({
      claimId: c1.claim._id,
      user: finder,
      decision: 'APPROVE',
      message: 'Matched KN-204',
      expectedVersion: c1.custodyVersion,
    });
    assert.equal(approved.custodyState, 'AUTHORIZED');

    const issued = await issuePickupCodeForClaimant({
      foundReportId: found._id,
      userId: studentA._id,
      campusId: 'niat-main',
    });
    assert.ok(issued.pickupCode);

    // New competing claim arrives BEFORE redemption -> revokes approval & code!
    const c2 = await submitClaim({
      user: studentB,
      data: {
        foundReportId: found._id.toString(),
        distinguishingDetails: 'Actually my flask with coffee stain',
      },
    });
    assert.equal(c2.custodyState, 'DISPUTED');

    // Old pickup code can no longer be redeemed
    await assert.rejects(
      () =>
        redeemPickupCode({
          foundReportId: found._id,
          claimantId: studentA._id,
          plainCode: issued.pickupCode,
          finderUser: finder,
        }),
      (err) => err.statusCode === 409
    );
  });

  it('allows exactly one successful redemption on concurrent double-redemption', async () => {
    const found = await Report.create({
      type: 'FOUND',
      userId: finder._id,
      campusId: 'niat-main',
      category: 'keys',
      title: 'Lab Locker Key',
      description: 'Found in Block A',
      occurredAt: new Date(),
      location: 'NIAT Academic Block A',
      privateEvidence: { hiddenMarks: 'Red tag 44', serialOrIdentifierHint: 'KEY-44' },
    });

    const c1 = await submitClaim({
      user: studentA,
      data: {
        foundReportId: found._id.toString(),
        distinguishingDetails: 'Red tag 44',
        serialHint: 'KEY-44',
      },
    });

    await reviewClaimAsFinder({
      claimId: c1.claim._id,
      user: finder,
      decision: 'APPROVE',
      message: 'Matched KEY-44',
      expectedVersion: c1.custodyVersion,
    });

    const issued = await issuePickupCodeForClaimant({
      foundReportId: found._id,
      userId: studentA._id,
      campusId: 'niat-main',
    });

    const results = await Promise.allSettled([
      redeemPickupCode({
        foundReportId: found._id,
        claimantId: studentA._id,
        plainCode: issued.pickupCode,
        finderUser: finder,
      }),
      redeemPickupCode({
        foundReportId: found._id,
        claimantId: studentA._id,
        plainCode: issued.pickupCode,
        finderUser: finder,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.statusCode, 409);
  });
});
