// Keeps the list of dietitians: the accounts that may use dietitian mode (add clients, read their diaries, write to them).
// A dietitian signs in to the app like anyone else, with the email given here.
// Usage: npm run dietitian -- add <email> [name]
//        npm run dietitian -- remove <email>
//        npm run dietitian -- list

import { sqlClient } from '../client';
import { listDietitians, setDietitian } from '../../v1/services/dietitianService';

async function main() {
  const [action, email, ...name] = process.argv.slice(2);
  if (action === 'add' || action === 'remove') {
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Give the email address the dietitian signs in with.');
    await setDietitian(email, action === 'add', name.join(' '));
    console.log(action === 'add' ? `${email} is now a dietitian.` : `${email} is no longer a dietitian.`);
  } else if (action !== 'list' && action !== undefined) {
    throw new Error('Use: add <email> [name], remove <email>, or list');
  }
  const all = await listDietitians();
  console.log(all.length ? all.map(d => `${d.email}${d.name ? `  (${d.name})` : ''}`).join('\n') : 'No dietitians yet.');
}

main()
  .catch(err => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
