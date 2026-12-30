import assert from 'node:assert/strict';
import test from 'node:test';
import '../web/account.js';

const { create } = globalThis.__plannerAccount;
const provider = { statusUrl: 'https://city.test/api/me', pageUrl: 'https://city.test/account/' };
const answers = body => async () => ({ ok: true, json: async () => body });

test('a city without an account service lets everyone publish', async () => {
    const account = create({ fetchImpl: () => assert.fail('nothing to ask') });
    assert.equal(await account.needsSignIn(), false);
    assert.equal(account.refused(401, { reason: 'sign_in_required' }), false);
});

test('sign-in is asked for only when the service says nobody is signed in', async () => {
    assert.equal(await create({ provider, fetchImpl: answers({ signed_in: false }) }).needsSignIn(), true);
    assert.equal(await create({ provider, fetchImpl: answers({ signed_in: true }) }).needsSignIn(), false);
    assert.equal(await create({ provider, fetchImpl: async () => { throw new Error('offline'); } }).needsSignIn(), false);
    assert.equal(await create({ provider, fetchImpl: async () => ({ ok: false }) }).needsSignIn(), false);
});

test('the votes marked are the signed-in account\'s own; none without accounts or an answer', async () => {
    assert.deepEqual(await create({ provider, fetchImpl: answers({ votes: { 8: -1 } }) }).votes('/votes'), { 8: -1 });
    assert.deepEqual(await create({ fetchImpl: () => assert.fail('nothing to ask') }).votes('/votes'), {});
    assert.deepEqual(await create({ provider, fetchImpl: async () => ({ ok: false }) }).votes('/votes'), {});
    assert.deepEqual(await create({ provider, fetchImpl: async () => { throw new Error('offline'); } }).votes('/votes'), {});
});

test('the planner API\'s refusal is told apart from other errors', () => {
    const account = create({ provider });
    assert.equal(account.refused(401, { reason: 'sign_in_required' }), true);
    assert.equal(account.refused(403, { reason: 'sign_in_required' }), false);
    assert.equal(account.refused(401, {}), false);
});
