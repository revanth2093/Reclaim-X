import { Claim } from '../models/Claim.js';

export async function migratePendingClaimsToFinderReview() {
  const result = await Claim.updateMany(
    { status: 'REVIEW' },
    { $set: { status: 'FINDER_REVIEW' } }
  );
  return result.modifiedCount || 0;
}
