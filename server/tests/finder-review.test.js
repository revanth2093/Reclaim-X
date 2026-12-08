import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { Claim } from '../src/models/Claim.js';
import { loginUser } from '../src/services/auth.service.js';
import { migratePendingClaimsToFinderReview } from '../src/services/migrations.js';

describe('Finder-owned claim review and secure recovery', () => {
  let server;
  let baseUrl;
  let saiteja;
  let punith;
  let otherOwner;
  let saitejaToken;
  let punithToken;
  let otherOwnerToken;

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_IN_MEMORY_DB = 'true';
    process.env.JWT_SECRET = 'test_jwt_secret_1234567890abcdef';
    process.env.HMAC_SECRET = 'test_hmac_secret_1234567890abcdef';
    process.env.GEMINI_API_KEY = '';
    await connectDb('');

    const passwordHash = await bcrypt.hash('Test@123', 10);
    [saiteja, punith, otherOwner] = await User.create([
      {
        email: 'saiteja.test@niat.edu',
        passwordHash,
        name: 'Saiteja',
        role: 'student',
        campusId: 'niat-main',
      },
      {
        email: 'punith.test@niat.edu',
        passwordHash,
        name: 'Punith',
        role: 'student',
        campusId: 'niat-main',
      },
      {
        email: 'other.owner.test@niat.edu',
        passwordHash,
        name: 'Other Owner',
        role: 'student',
        campusId: 'niat-main',
      },
    ]);

    saitejaToken = (await loginUser({ email: saiteja.email, password: 'Test@123' })).token;
    punithToken = (await loginUser({ email: punith.email, password: 'Test@123' })).token;
    otherOwnerToken = (await loginUser({ email: otherOwner.email, password: 'Test@123' })).token;

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await disconnectDb();
  });

  async function apiJson(path, { method = 'GET', token, body } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, json: await response.json() };
  }

  it('notifies, resolves competing claims, authorizes only the finder, and consumes one pickup code', async () => {
    const foundResponse = await apiJson('/api/reports', {
      method: 'POST',
      token: punithToken,
      body: {
        type: 'FOUND',
        category: 'electronics',
        title: 'Black Wireless Earbuds Case',
        description: 'Found near NIAT Innovation Hub',
        location: 'NIAT Innovation Hub',
        occurredAt: new Date().toISOString(),
        primaryColor: 'black',
        hiddenMarks: 'Blue star sticker under the battery cover',
        serialOrIdentifierHint: 'PX-7788',
      },
    });
    assert.equal(foundResponse.status, 201);
    const foundReportId = foundResponse.json.data.report._id;

    const lostResponse = await apiJson('/api/reports', {
      method: 'POST',
      token: saitejaToken,
      body: {
        type: 'LOST',
        category: 'electronics',
        title: 'My Black Earbuds Case',
        description: 'Lost my black wireless earbuds case near the hub',
        location: 'NIAT Innovation Hub',
        occurredAt: new Date().toISOString(),
        primaryColor: 'black',
      },
    });
    assert.equal(lostResponse.status, 201);

    const otherLostResponse = await apiJson('/api/reports', {
      method: 'POST',
      token: otherOwnerToken,
      body: {
        type: 'LOST',
        category: 'electronics',
        title: 'Other Black Earbuds',
        description: 'Lost black earbuds around campus',
        location: 'NIAT Innovation Hub',
        occurredAt: new Date().toISOString(),
      },
    });
    assert.equal(otherLostResponse.status, 201);

    const weakClaim = await apiJson('/api/claims', {
      method: 'POST',
      token: saitejaToken,
      body: {
        foundReportId,
        lostReportId: lostResponse.json.data.report._id,
        distinguishingDetails: 'Black earbuds case, lost near the hub',
      },
    });
    assert.equal(weakClaim.status, 201);
    const saitejaClaimId = weakClaim.json.data.claim._id;

    const falseClaim = await apiJson('/api/claims', {
      method: 'POST',
      token: otherOwnerToken,
      body: {
        foundReportId,
        lostReportId: otherLostResponse.json.data.report._id,
        distinguishingDetails: 'My blue earbuds case with a white label',
        serialHint: 'WRONG-333',
      },
    });
    assert.equal(falseClaim.status, 201);
    const otherClaimId = falseClaim.json.data.claim._id;

    const incoming = await apiJson('/api/claims/incoming', { token: punithToken });
    assert.equal(incoming.status, 200);
    const foundCase = incoming.json.data.foundReports.find(
      (item) => item.foundReport.id === foundReportId
    );
    assert.ok(foundCase);
    assert.equal(foundCase.foundReport.custodyState, 'DISPUTED');
    assert.equal(foundCase.claims.length, 2);
    const visibleSaitejaClaim = foundCase.claims.find((item) => item.id === saitejaClaimId);
    assert.equal(visibleSaitejaClaim.claimant.name, 'Saiteja');
    assert.equal(Object.hasOwn(visibleSaitejaClaim.claimant, 'email'), false);
    assert.ok(visibleSaitejaClaim.evidenceAssessment.overallStatus);
    assert.ok(foundCase.claims.some((item) =>
      item.evidenceAssessment.items.some((assessment) => assessment.verdict === 'CONTRADICTED')
    ));

    const claimantIncoming = await apiJson('/api/claims/incoming', { token: saitejaToken });
    assert.deepEqual(claimantIncoming.json.data.foundReports, []);

    const unauthorizedDecision = await apiJson(`/api/claims/${saitejaClaimId}/review`, {
      method: 'POST',
      token: saitejaToken,
      body: { decision: 'REJECT', message: 'Not my found item', expectedVersion: foundCase.foundReport.custodyVersion },
    });
    assert.equal(unauthorizedDecision.status, 403);

    const unresolvedApproval = await apiJson(`/api/claims/${saitejaClaimId}/review`, {
      method: 'POST',
      token: punithToken,
      body: { decision: 'APPROVE', expectedVersion: foundCase.foundReport.custodyVersion },
    });
    assert.equal(unresolvedApproval.status, 409);

    const requestedEvidence = await apiJson(`/api/claims/${saitejaClaimId}/review`, {
      method: 'POST',
      token: punithToken,
      body: {
        decision: 'REQUEST_EVIDENCE',
        message: 'Please provide the hidden sticker detail and a serial fragment.',
        expectedVersion: foundCase.foundReport.custodyVersion,
      },
    });
    assert.equal(requestedEvidence.status, 200);
    assert.equal(requestedEvidence.json.data.claimStatus, 'EVIDENCE_REQUESTED');

    const afterRequest = await apiJson('/api/claims/incoming', { token: punithToken });
    const currentVersion = afterRequest.json.data.foundReports[0].foundReport.custodyVersion;
    const rejectedClaim = await apiJson(`/api/claims/${otherClaimId}/review`, {
      method: 'POST',
      token: punithToken,
      body: {
        decision: 'REJECT',
        message: 'The submitted color and serial contradict the item evidence.',
        expectedVersion: currentVersion,
      },
    });
    assert.equal(rejectedClaim.status, 200);

    const ownerDecisionNotice = await apiJson('/api/notifications', { token: otherOwnerToken });
    assert.ok(ownerDecisionNotice.json.data.notifications.some(
      (notification) => notification.claimId === otherClaimId && notification.type === 'CLAIM_UPDATE'
    ));
    const afterRejection = await apiJson('/api/claims/incoming', { token: punithToken });
    const caseAfterRejection = afterRejection.json.data.foundReports[0];
    assert.equal(
      caseAfterRejection.claims.find((item) => item.id === saitejaClaimId).status,
      'EVIDENCE_REQUESTED'
    );
    const prematureApproval = await apiJson(`/api/claims/${saitejaClaimId}/review`, {
      method: 'POST',
      token: punithToken,
      body: {
        decision: 'APPROVE',
        message: 'More evidence is still required.',
        expectedVersion: caseAfterRejection.foundReport.custodyVersion,
      },
    });
    assert.equal(prematureApproval.status, 409);

    const updatedClaim = await apiJson('/api/claims', {
      method: 'POST',
      token: saitejaToken,
      body: {
        foundReportId,
        lostReportId: lostResponse.json.data.report._id,
        distinguishingDetails: 'Blue star sticker under the battery cover',
        serialHint: 'PX-7788',
      },
    });
    assert.equal(updatedClaim.status, 201);
    assert.equal(updatedClaim.json.data.claim.evidenceAssessment.overallStatus, 'SUPPORTED');
    assert.equal(
      updatedClaim.json.data.arbitrationRecommendation,
      'ELIGIBLE_FOR_STAFF_REVIEW'
    );

    const readyForApproval = await apiJson('/api/claims/incoming', { token: punithToken });
    const approvedCase = readyForApproval.json.data.foundReports[0];
    const eligibleClaim = approvedCase.claims.find((item) => item.id === saitejaClaimId);
    assert.equal(eligibleClaim.canApprove, true);

    const approved = await apiJson(`/api/claims/${saitejaClaimId}/review`, {
      method: 'POST',
      token: punithToken,
      body: {
        decision: 'APPROVE',
        message: 'The private serial and hidden mark match.',
        expectedVersion: approvedCase.foundReport.custodyVersion,
      },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.json.data.custodyState, 'AUTHORIZED');

    const claimantNotices = await apiJson('/api/notifications', { token: saitejaToken });
    assert.ok(claimantNotices.json.data.notifications.some(
      (notification) => notification.type === 'RECOVERY_AUTHORIZED'
    ));
    const finderNotices = await apiJson('/api/notifications', { token: punithToken });
    assert.ok(finderNotices.json.data.notifications.some(
      (notification) => notification.claimId === saitejaClaimId
    ));

    const issued = await apiJson(`/api/recovery/${foundReportId}/issue`, {
      method: 'POST',
      token: saitejaToken,
      body: {},
    });
    assert.equal(issued.status, 200);
    assert.ok(issued.json.data.pickupCode);

    const pickupStatus = await apiJson(`/api/recovery/${foundReportId}/status`, {
      token: saitejaToken,
    });
    const redemption = {
      claimantId: saiteja._id.toString(),
      pickupCode: issued.json.data.pickupCode,
      expectedVersion: pickupStatus.json.data.custodyVersion,
    };
    const claimantRedeem = await apiJson(`/api/recovery/${foundReportId}/redeem`, {
      method: 'POST',
      token: saitejaToken,
      body: redemption,
    });
    assert.equal(claimantRedeem.status, 403);

    const handovers = await Promise.all([
      apiJson(`/api/recovery/${foundReportId}/redeem`, {
        method: 'POST',
        token: punithToken,
        body: redemption,
      }),
      apiJson(`/api/recovery/${foundReportId}/redeem`, {
        method: 'POST',
        token: punithToken,
        body: redemption,
      }),
    ]);
    assert.equal(handovers.filter((result) => result.status === 200).length, 1);
    assert.equal(handovers.filter((result) => result.status === 409).length, 1);

    const recovered = await apiJson(`/api/recovery/${foundReportId}/status`, {
      token: saitejaToken,
    });
    assert.equal(recovered.json.data.custodyState, 'RECOVERED');
  });

  it('migrates only legacy staff-review claims without changing their evidence', async () => {
    const legacyClaim = await Claim.create({
      foundReportId: saiteja._id,
      claimantId: saiteja._id,
      campusId: saiteja.campusId,
      status: 'REVIEW',
      submittedEvidence: {
        distinguishingDetails: 'Legacy private evidence remains intact',
      },
    });
    const heldClaim = await Claim.create({
      foundReportId: punith._id,
      claimantId: punith._id,
      campusId: punith.campusId,
      status: 'HOLD',
      submittedEvidence: {
        distinguishingDetails: 'Unresolved evidence remains on hold',
      },
    });

    assert.equal(await migratePendingClaimsToFinderReview(), 1);
    const migratedClaim = await Claim.findById(legacyClaim._id);
    const unchangedClaim = await Claim.findById(heldClaim._id);
    assert.equal(migratedClaim.status, 'FINDER_REVIEW');
    assert.equal(
      migratedClaim.submittedEvidence.distinguishingDetails,
      'Legacy private evidence remains intact'
    );
    assert.equal(unchangedClaim.status, 'HOLD');
  });
});
