import { matchingService } from '../src/modules/driver-matching-engine';
import { returnTripService } from '../src/modules/driver-matching-engine/services/returnTrip.service';
import { enqueueSurgeDetection } from '../src/modules/driver-matching-engine/queue/matching.queue';

async function verify() {
  const freightRequestId = '772a014c-2523-4e61-a6b9-b2bdd8e29c9a';

  try {
    const result = await matchingService.startMatch(freightRequestId);
    console.log('Result:', JSON.stringify(result, null, 2));
    // test return trip suggestion (no-op if IDs don't exist)
    await returnTripService.suggestReturnTripsForDriver('00000000-0000-0000-0000-000000000000').catch(() => {});
    // enqueue surge detection job once
    await enqueueSurgeDetection().catch(() => {});
  } catch (error) {
    console.error('Error:', error);
  }
}

verify().finally(() => process.exit());
