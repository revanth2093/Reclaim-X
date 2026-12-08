import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { Investigation } from '../src/models/Investigation.js';
import { processPendingJobsOnce } from '../src/services/job.service.js';

describe('API Security, Reverse Report Order, Media Auth, and Worker Recovery', () => {
  let server;
  let baseUrl;

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_IN_MEMORY_DB = 'true';
    process.env.JWT_SECRET = 'test_jwt_secret_1234567890abcdef';
    process.env.HMAC_SECRET = 'test_hmac_secret_1234567890abcdef';
    process.env.GEMINI_API_KEY = '';
    await connectDb('');

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const adminHash = await bcrypt.hash('Staff@123', 8);
    await User.create({
      email: 'staff@niat.edu',
      passwordHash: adminHash,
      name: 'Staff',
      role: 'admin',
      campusId: 'niat-main',
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await disconnectDb();
  });

  async function apiJson(path, { method = 'GET', token, body } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, json };
  }

  it('prevents role escalation on signup and exposes honest health status', async () => {
    const health = await apiJson('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.data.db.connected, true);
    assert.equal(health.json.data.ai.configured, false);

    // Attempt role escalation on signup
    const signup = await apiJson('/api/auth/signup', {
      method: 'POST',
      body: {
        name: 'Attacker',
        email: 'attacker@niat.edu',
        password: 'Password123',
        role: 'admin',
      },
    });
    assert.equal(signup.status, 201);
    assert.equal(signup.json.data.user.role, 'student');
  });

  it('supports LOST-first -> WAITING_MATCH -> FOUND arrives -> resumes investigation, and blocks claimant access to found photos', async () => {
    const ownerSignup = await apiJson('/api/auth/signup', {
      method: 'POST',
      body: { name: 'Owner', email: 'owner@niat.edu', password: 'Password123' },
    });
    const ownerToken = ownerSignup.json.data.token;

    const finderSignup = await apiJson('/api/auth/signup', {
      method: 'POST',
      body: { name: 'Finder', email: 'finder@niat.edu', password: 'Password123' },
    });
    const finderToken = finderSignup.json.data.token;

    // 1. Owner logs LOST report first (no found item exists yet)
    const lostRes = await apiJson('/api/reports', {
      method: 'POST',
      token: ownerToken,
      body: {
        type: 'LOST',
        category: 'accessories',
        title: 'Leather Card Holder',
        description: 'Lost a brown leather card holder near NIAT Auditorium',
        location: 'NIAT Auditorium',
        occurredAt: new Date(Date.now() - 3600000).toISOString(),
        primaryColor: 'brown',
      },
    });
    assert.equal(lostRes.status, 201);
    const invId = lostRes.json.data.investigationId;

    await processPendingJobsOnce();
    const invBefore = await apiJson(`/api/investigations/${invId}`, { token: ownerToken });
    assert.equal(invBefore.json.data.investigation.status, 'WAITING_MATCH');
    assert.equal(invBefore.json.data.lostReport.analysisStatus.status, 'FAILED'); // honest Gemini unconfigured failure!

    // 2. Finder logs FOUND report with a valid PNG image & secret notes
    // Minimal valid 1x1 PNG bytes
    const pngBytes = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );
    const form = new FormData();
    form.append('type', 'FOUND');
    form.append('category', 'accessories');
    form.append('title', 'Brown Leather Card Wallet');
    form.append('description', 'Found brown leather card holder outside NIAT Auditorium');
    form.append('location', 'NIAT Auditorium');
    form.append('occurredAt', new Date().toISOString());
    form.append('primaryColor', 'brown');
    form.append('finderSecretNotes', 'Contains library slip #7712');
    form.append('images', new Blob([pngBytes], { type: 'image/png' }), 'wallet.png');

    const foundUploadRes = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${finderToken}` },
      body: form,
    });
    const foundUploadJson = await foundUploadRes.json();
    assert.equal(foundUploadRes.status, 201);
    const mediaId = foundUploadJson.data.report.imageRefs[0].mediaId;

    // 3. Process pending worker ticks -> wakes owner's investigation!
    await processPendingJobsOnce();
    await processPendingJobsOnce();

    const invAfter = await apiJson(`/api/investigations/${invId}`, { token: ownerToken });
    assert.ok(invAfter.json.data.investigation.candidateMatches.length >= 1);
    assert.notEqual(invAfter.json.data.investigation.status, 'WAITING_MATCH');

    // 4. Unauthorized photo access: owner/claimant CANNOT access finder's uploaded photo (403)
    const mediaAsOwner = await fetch(`${baseUrl}/api/media/${mediaId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(mediaAsOwner.status, 403);

    // Uploader CAN access their own photo (200)
    const mediaAsFinder = await fetch(`${baseUrl}/api/media/${mediaId}`, {
      headers: { Authorization: `Bearer ${finderToken}` },
    });
    assert.equal(mediaAsFinder.status, 200);

    // 5. Rejects invalid non-image upload
    const badForm = new FormData();
    badForm.append('type', 'FOUND');
    badForm.append('category', 'other');
    badForm.append('title', 'Fake Script Upload');
    badForm.append('description', 'Testing magic byte check rejection');
    badForm.append('location', 'NIAT Cafeteria');
    badForm.append('occurredAt', new Date().toISOString());
    badForm.append('images', new Blob(['#!/bin/sh\necho pwn'], { type: 'image/png' }), 'evil.png');

    const badRes = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${finderToken}` },
      body: badForm,
    });
    assert.equal(badRes.status, 400);

    // 6. Expired lease reclamation on simulated worker crash
    await Investigation.updateOne(
      { _id: invId },
      {
        $inc: { evidenceRevision: 1 },
        $set: {
          jobStatus: 'PROCESSING',
          leaseUntil: new Date(Date.now() - 10000),
          runToken: 'crashed_worker_token',
        },
      }
    );
    const reclaimed = await processPendingJobsOnce();
    assert.ok(reclaimed >= 1);
    const invRecovered = await Investigation.findById(invId);
    assert.equal(invRecovered.jobStatus, 'IDLE');
    assert.equal(invRecovered.processedRevision, invRecovered.evidenceRevision);
  });
});
