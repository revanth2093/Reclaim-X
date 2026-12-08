import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Report } from '../src/models/Report.js';
import { submitClaim, reviewClaimAsFinder } from '../src/services/claim.service.js';
import { runArbitrationAgent } from '../src/agents/arbitration.agent.js';
import { Claim } from '../src/models/Claim.js';

describe('Competing Claims & Deterministic Arbitration', () => {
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
      { email: 'a@niat.edu', passwordHash: hash, name: 'Student A', role: 'student', campusId: 'niat-main' },
      { email: 'b@niat.edu', passwordHash: hash, name: 'Student B', role: 'student', campusId: 'niat-main' },
      { email: 'f@niat.edu', passwordHash: hash, name: 'Finder', role: 'student', campusId: 'niat-main' },
      { email: 'admin@niat.edu', passwordHash: hash, name: 'Staff', role: 'admin', campusId: 'niat-main' },
    ]);
  });

  after(async () => {
    await disconnectDb();
  });

  it('locks item as DISPUTED on competing claims and enforces HOLD when both claims are equally plausible/inconclusive', async () => {
    const found = await Report.create({
      type: 'FOUND',
      userId: finder._id,
      campusId: 'niat-main',
      category: 'electronics',
      title: 'Black Power Bank',
      description: 'Found near NIAT Cafeteria',
      occurredAt: new Date(),
      location: 'NIAT Cafeteria',
      publicAttributes: { primaryColor: 'black', brand: 'Anker' },
      privateEvidence: {
        hiddenMarks: 'Blue tape on bottom edge',
        serialOrIdentifierHint: 'ANK-9012',
      },
    });

    // Neither claimant knows the secret mark/serial -> both insufficient -> HOLD!
    const c1 = await submitClaim({
      user: studentA,
      data: {
        foundReportId: found._id.toString(),
        distinguishingDetails: 'It is a black Anker power bank I lost in cafeteria',
        serialHint: '',
        receiptNote: '',
      },
    });
    assert.equal(c1.custodyState, 'REVIEW');

    const c2 = await submitClaim({
      user: studentB,
      data: {
        foundReportId: found._id.toString(),
        distinguishingDetails: 'Black Anker portable charger dropped near cafeteria',
        serialHint: '',
        receiptNote: '',
      },
    });
    assert.equal(c2.custodyState, 'DISPUTED');

    const allClaims = await Claim.find({ foundReportId: found._id });
    const arb = await runArbitrationAgent({ foundReport: found, claims: allClaims });
    assert.equal(arb.recommendation, 'HOLD');
  });

  it('supports independent proof vs contradiction and rejects stale finder review versions', async () => {
    const found = await Report.create({
      type: 'FOUND',
      userId: finder._id,
      campusId: 'niat-main',
      category: 'electronics',
      title: 'SoundCore Earbuds Case',
      description: 'Found in Innovation Hub',
      occurredAt: new Date(),
      location: 'NIAT Innovation Hub',
      publicAttributes: { primaryColor: 'black', brand: 'SoundCore' },
      privateEvidence: {
        hiddenMarks: 'Gold star sticker inside lid and circular dent near USB-C port',
        serialOrIdentifierHint: 'SC-8841-NX',
      },
    });

    const lostA = await Report.create({
      type: 'LOST',
      userId: studentA._id,
      campusId: 'niat-main',
      category: 'electronics',
      title: 'Lost Earbuds Case',
      description: 'Lost in Innovation Hub',
      occurredAt: new Date(),
      location: 'NIAT Innovation Hub',
    });

    const lostB = await Report.create({
      type: 'LOST',
      userId: studentB._id,
      campusId: 'niat-main',
      category: 'electronics',
      title: 'Lost White Earbuds',
      description: 'Lost near Hub',
      occurredAt: new Date(),
      location: 'NIAT Innovation Hub',
    });

    const resA = await submitClaim({
      user: studentA,
      data: {
        foundReportId: found._id.toString(),
        lostReportId: lostA._id.toString(),
        distinguishingDetails: 'Gold star sticker inside lid and circular dent near USB-C port',
        serialHint: '8841-NX',
        receiptNote: 'Bought Oct 2025',
      },
    });
    assert.equal(resA.claim.evidenceAssessment.overallStatus, 'SUPPORTED');

    const resB = await submitClaim({
      user: studentB,
      data: {
        foundReportId: found._id.toString(),
        lostReportId: lostB._id.toString(),
        distinguishingDetails: 'Pure white matte finish',
        serialHint: '9999-ZZ',
        receiptNote: '',
      },
    });
    assert.equal(resB.claim.evidenceAssessment.overallStatus, 'CONTRADICTED');
    assert.equal(resB.custodyState, 'DISPUTED');

    // Stale version check must reject with 409
    await assert.rejects(
      () =>
        reviewClaimAsFinder({
          claimId: resA.claim._id,
          user: finder,
          decision: 'APPROVE',
          message: 'Verified serial and sticker',
          expectedVersion: 0, // stale!
        }),
      (err) => err.statusCode === 409
    );

    // Valid version approves A while B's lost report returns to WAITING_MATCH.
    const approved = await reviewClaimAsFinder({
      claimId: resA.claim._id,
      user: finder,
      decision: 'APPROVE',
      message: 'Confirmed SC-8841-NX and gold star sticker',
      expectedVersion: resB.custodyVersion,
    });
    assert.equal(approved.custodyState, 'AUTHORIZED');

    const refreshedLostB = await Report.findById(lostB._id);
    assert.equal(refreshedLostB.state, 'WAITING_MATCH');
  });
});
