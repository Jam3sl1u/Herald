// Runs the stand-in Discord by itself for tests/deploy.sh, and prints its address.
import { FakeDiscord } from './fake-discord.js';

const fake = await FakeDiscord.start();
fake.channel('general');
console.log(fake.options.rest.api);
