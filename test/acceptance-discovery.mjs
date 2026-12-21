import assert from 'node:assert/strict';
import test from 'node:test';
import {acceptance} from '../src/guard/acceptance.mjs';

const user = {info:{role:'user'},parts:[{type:'text',text:'Implement and verify the feature'}]};
const tool = (tool, input, exit, output) => ({
  info:{role:'assistant'},
  parts:[{type:'tool',tool,state:{input,status:'completed',metadata:{exit},output}}]
});
const shell = (command, exit=0, output='fixture', workdir='/fixture') => tool('bash',{command,workdir},exit,output);
const edit = tool('edit',{filePath:'logic.js'},undefined,'edited');
const review = (...parts) => {
  const messages = structuredClone([user, ...parts]);
  acceptance(messages);
  return messages.at(-1).parts.at(-1).state.output;
};
const discovery = /command did not execute tests/;
const missing = /No recognized clean shell check after the last edit/;

for (const command of [
  'pytest --collect-only tests',
  'py -m pytest --collectonly',
  'python -m pytest "--co"',
  'uv run pytest --co',
  'npx.cmd playwright test --list',
  'pnpm exec playwright test --list',
  'jest --listTests',
  'npx.cmd jest --listTests=true',
  'cargo test --no-run',
  'cargo test --workspace -- --list'
]) test(command, () => {
  const output = review(edit, shell(command));
  assert.match(output, discovery);
  assert.match(output, missing);
  assert.doesNotMatch(output, /No tests ran in at least one check/);
});

for (const command of [
  'pytest -- tests/--co',
  'pytest -k "foo --co"',
  'playwright test --grep="contains --list"',
  'jest --listTests=false',
  'jest --testNamePattern="foo --listTests"',
  'cargo test no-run',
  'npm run build -- --list'
]) test('normal verification: '+command, () => {
  assert.equal(review(edit, shell(command)), 'fixture');
});

test('listing does not resolve a failed test run or satisfy a later edit', () => {
  const output = review(shell('pytest tests', 1),edit,shell('pytest --co tests'));
  assert.match(output, /failed without a confirmed clean rerun/);
  assert.match(output, discovery);
  assert.match(output, missing);
  assert.equal(review(shell('pytest tests', 1),edit,shell('pytest --co tests'),shell('pytest tests',0,'1 passed')), '1 passed');
});

test('an earlier listing does not taint a later successful check', () => {
  assert.equal(review(edit,shell('pytest --co'),shell('pytest',0,'1 passed')), '1 passed');
});

test('a failed listing still reports its failure without credit for running tests', () => {
  const output = review(edit,shell('pytest --co', 1, 'collection failed'));
  assert.match(output, discovery);
  assert.match(output, /failed without/);
  assert.match(output, missing);
});


test('trailing shell comments are not runner arguments', () => {
  assert.equal(review(edit,shell('pytest tests # --co')), 'fixture');
  assert.match(review(edit,shell('pytest --co # list only')), discovery);
});

test('listing before shell redirection never counts as a run', () => {
  assert.match(review(edit,shell('pytest --co > collection.txt')), discovery);
  assert.match(review(edit,shell('pytest --co > collection.txt')), missing);
});

test('reading, lint, another path and another workdir retain discovery evidence', () => {
  const list = shell('pytest --co tests/a.py');
  for(const later of [tool('read',{},undefined,'source'), shell('npm run lint'),
    shell('pytest tests/b.py'), shell('pytest tests/a.py',0,'passed','/elsewhere')]) {
    assert.match(review(edit,list,later), discovery);
  }
  assert.equal(review(edit,list,shell('pytest tests/a.py',0,'1 passed')), '1 passed');
});

test('successful listing clears a failed collection, not failure of test execution', () => {
  const output = review(edit,shell('pytest --co', 2),shell('pytest --co'));
  assert.doesNotMatch(output, /failed without/);
  assert.match(output, discovery);
  assert.match(output, missing);
});

test('last Jest boolean wins, and a second Cargo delimiter stops flag parsing', () => {
  assert.equal(review(edit,shell('jest --listTests --listTests=false')), 'fixture');
  assert.match(review(edit,shell('jest --listTests=false --listTests')), discovery);
  assert.equal(review(edit,shell('cargo test -- -- --list')), 'fixture');
  assert.equal(review(edit,shell('cargo test --')), 'fixture');
});


test('ambiguous chains are not reported as discovery or accepted as clean', () => {
  const output = review(edit,shell('pytest --co > collection.txt && pytest -q',0,'3 passed in 0.03s'));
  assert.doesNotMatch(output, discovery);
  assert.match(output, missing);
});

test('same suite needs positive test evidence to retire the discovery note', () => {
  assert.match(review(edit,shell('pytest --co'),shell('pytest',0,'Process finished')), discovery);
  assert.match(review(edit,shell('pytest --co'),shell('pytest',0,'3 passed', '/other')), discovery);
});

test('comparison operators inside quoted test settings are not redirects', () => {
  assert.match(review(edit,shell("pytest --co -o 'junit_suite_name=suite > threshold'")), discovery);
});

test('OpenCode guard passes the caveat to the model without changing source output', async () => {
  const {CzekGuard} = await import('../src/guard/index.mjs');
  const guard = await CzekGuard({}, {look:false,search:false});
  const messages = structuredClone([user, edit, shell('pytest --co tests/a.py',0,'3 tests collected'), shell('npm run lint')]);
  const original = messages.at(-1).parts[0];
  await guard['experimental.chat.messages.transform']({}, {messages});
  assert.equal(original.state.output, 'fixture');
  assert.match(messages.at(-1).parts[0].state.output, discovery);
});
