import bcrypt from 'bcryptjs';
import { validateEnv, env } from '../src/config/env.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Report } from '../src/models/Report.js';
import { Investigation } from '../src/models/Investigation.js';
import { Claim } from '../src/models/Claim.js';
import { Notification } from '../src/models/Notification.js';
import { AgentEvent } from '../src/models/AgentEvent.js';
import { processPendingJobsOnce } from '../src/services/job.service.js';

async function seed() {
  validateEnv();
  const seedPasswords = {
    student: process.env.SEED_STUDENT_PASSWORD,
    finder: process.env.SEED_FINDER_PASSWORD,
    admin: process.env.SEED_ADMIN_PASSWORD,
  };
  const missingPasswords = Object.entries(seedPasswords)
    .filter(([, password]) => !password)
    .map(([role]) => `SEED_${role.toUpperCase()}_PASSWORD`);
  if (missingPasswords.length > 0) {
    throw new Error(`Set seed-only passwords in server/.env: ${missingPasswords.join(', ')}`);
  }

  await connectDb();

  const campusId = env.campusDefault;

  // Clear existing seed records only (or reset demo database cleanly)
  await Promise.all([
    AgentEvent.deleteMany({}),
    Notification.deleteMany({}),
    Claim.deleteMany({}),
    Investigation.deleteMany({}),
    Report.deleteMany({}),
    User.deleteMany({}),
  ]);

  const [student1Hash, student2Hash, finderHash, adminHash] = await Promise.all([
    bcrypt.hash(seedPasswords.student, 10),
    bcrypt.hash(seedPasswords.student, 10),
    bcrypt.hash(seedPasswords.finder, 10),
    bcrypt.hash(seedPasswords.admin, 10),
  ]);

  const [aarav, meera, rohan, staff] = await User.create([
    {
      email: 'aarav@niat.edu',
      passwordHash: student1Hash,
      name: 'Aarav Kulkarni',
      role: 'student',
      campusId,
      isSeed: true,
    },
    {
      email: 'meera@niat.edu',
      passwordHash: student2Hash,
      name: 'Meera Nair',
      role: 'student',
      campusId,
      isSeed: true,
    },
    {
      email: 'rohan.finder@niat.edu',
      passwordHash: finderHash,
      name: 'Rohan Deshmukh',
      role: 'student',
      campusId,
      isSeed: true,
    },
    {
      email: 'staff@niat.edu',
      passwordHash: adminHash,
      name: 'Kavya Rao (Campus Custody)',
      role: 'admin',
      campusId,
      isSeed: true,
    },
  ]);

  const now = Date.now();

  // Seed FOUND items (synthetic fictional campus items)
  const foundEarbuds = await Report.create({
    type: 'FOUND',
    userId: rohan._id,
    campusId,
    category: 'electronics',
    title: 'Matte Black Wireless Earbuds Charging Case',
    description:
      'Found a matte black wireless earbuds charging case on the wooden workbench near the 3D printer bay in NIAT Innovation Hub.',
    occurredAt: new Date(now - 3 * 60 * 60 * 1000),
    occurredAtUncertaintyHours: 2,
    location: 'NIAT Innovation Hub',
    publicAttributes: {
      brand: 'SoundCore',
      model: 'Liberty 4 NC',
      primaryColor: 'black',
      secondaryColor: 'gold',
      shape: 'pebble charging case',
      distinguishingMarks: ['faint scuff on front hinge'],
      ocrText: '',
      extractedTags: ['earbuds', 'charging case', 'wireless', 'black', 'matte'],
      unknownFields: [],
      provenance: {
        brand: 'user_reported',
        primaryColor: 'user_reported',
        seed: 'observed',
      },
    },
    privateEvidence: {
      hiddenMarks: 'Tiny gold star sticker inside the upper lid and circular dent near USB-C port',
      serialOrIdentifierHint: 'SC-8841-NX',
      finderSecretNotes: 'Right earbud rubber tip is slightly torn; left tip is intact.',
      finderAnswers: [],
    },
    state: 'OPEN',
    analysisStatus: {
      status: 'COMPLETED',
      source: 'user-only',
      model: 'seed-demo',
      attempts: 1,
      lastAttemptAt: new Date(),
    },
    isSeed: true,
  });

  await Report.create({
    type: 'FOUND',
    userId: rohan._id,
    campusId,
    category: 'accessories',
    title: 'Brushed Brass Insulated Flask (500ml)',
    description:
      'Left on the second-floor quiet reading desk at NIAT Central Library. Has a woven leather strap attached to the cap.',
    occurredAt: new Date(now - 18 * 60 * 60 * 1000),
    occurredAtUncertaintyHours: 4,
    location: 'NIAT Central Library',
    publicAttributes: {
      brand: 'Kinto',
      model: 'Travel Tumbler 500',
      primaryColor: 'brass',
      secondaryColor: 'brown',
      shape: 'cylindrical flask',
      distinguishingMarks: ['leather wrist strap on lid'],
      extractedTags: ['flask', 'tumbler', 'brass', 'leather strap', 'library'],
      provenance: { seed: 'user_reported' },
    },
    privateEvidence: {
      hiddenMarks: 'Initials A.V. etched on the base rim',
      serialOrIdentifierHint: 'KN-204',
      finderSecretNotes: 'Inside cap gasket has a small coffee stain.',
    },
    state: 'OPEN',
    analysisStatus: {
      status: 'COMPLETED',
      source: 'user-only',
      model: 'seed-demo',
      attempts: 1,
      lastAttemptAt: new Date(),
    },
    isSeed: true,
  });

  // Seed a LOST report from Aarav (incomplete description so adaptive investigation asks clarifying question!)
  const aaravLost = await Report.create({
    type: 'LOST',
    userId: aarav._id,
    campusId,
    category: 'electronics',
    title: 'Wireless Earbuds Case (Black)',
    description:
      'Misplaced my black wireless earbuds case during the robotics sprint at the Innovation Hub.',
    occurredAt: new Date(now - 5 * 60 * 60 * 1000),
    occurredAtUncertaintyHours: 3,
    location: 'NIAT Innovation Hub',
    publicAttributes: {
      brand: 'unknown',
      model: 'unknown',
      primaryColor: 'black',
      secondaryColor: 'unknown',
      shape: 'charging case',
      distinguishingMarks: [],
      extractedTags: ['earbuds', 'case', 'black', 'robotics', 'innovation hub'],
      unknownFields: ['brand', 'model', 'distinguishingMarks'],
      provenance: { primaryColor: 'user_reported' },
    },
    privateEvidence: {
      hiddenMarks: 'Gold star sticker inside the lid',
      serialOrIdentifierHint: '8841-NX',
    },
    state: 'OPEN',
    analysisStatus: {
      status: 'COMPLETED',
      source: 'user-only',
      model: 'seed-demo',
      attempts: 1,
      lastAttemptAt: new Date(),
    },
    isSeed: true,
  });

  const aaravInv = await Investigation.create({
    lostReportId: aaravLost._id,
    userId: aarav._id,
    campusId,
    status: 'OPEN',
    evidenceRevision: 1,
    processedRevision: 0,
    jobStatus: 'QUEUED',
    isSeed: true,
  });

  await AgentEvent.create({
    investigationId: aaravInv._id,
    campusId,
    agent: 'Orchestrator',
    action: 'ANALYZE',
    safeSummary: 'Seeded demonstration case initialized; queuing deterministic/AI candidate inspection.',
    evidenceRefs: [`seed_report:${aaravLost._id}`],
    outcome: 'SUCCESS',
    modelOrSource: 'seed-demo',
    eventKey: `seed-init:${aaravInv._id}`,
  });

  // Run one worker pass so Aarav's seeded investigation populates real candidate matching & adaptive question
  await processPendingJobsOnce();

  console.log('RECLAIM X seed completed successfully.');
  console.log('Demo Accounts (passwords configured in local server/.env):');
  console.log(`- Student 1: ${aarav.email}`);
  console.log(`- Student 2: ${meera.email}`);
  console.log(`- Finder:    ${rohan.email}`);
  console.log(`- Admin:     ${staff.email}`);
  console.log(`Seeded Found Earbuds ID: ${foundEarbuds._id}`);

  await disconnectDb();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
