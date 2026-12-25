// The photos users sent in for foods that have none, from the command line. The control
// panel's "Photos from users" page does the same with buttons.
// Usage: npm run photos -- list
//        npm run photos -- approve <photo id>   (the photo becomes the food's picture)
//        npm run photos -- reject <photo id>

import { listFoodPhotos, reviewFoodPhoto } from '../../v1/services/foodPhotoService';
import { sqlClient } from '../client';

async function main() {
  const [action, id] = process.argv.slice(2);
  if (action === 'approve' || action === 'reject') {
    if (!id) throw new Error('Give the photo id from the email or from the list.');
    await reviewFoodPhoto(id, action === 'approve');
    console.log(action === 'approve' ? 'Approved: it is now the picture of that food.' : 'Rejected and deleted.');
    return;
  }
  if (action !== 'list' && action !== undefined) throw new Error('Use: list, approve <id>, or reject <id>');
  const { photos } = await listFoodPhotos('pending', 100, 0);
  console.log(photos.length ? photos.map(p => `${p.id}  ${p.brand ?? ''} ${p.foodName}\n    ${p.imageUrl}`).join('\n') : 'No photos waiting.');
}

main()
  .catch(err => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
