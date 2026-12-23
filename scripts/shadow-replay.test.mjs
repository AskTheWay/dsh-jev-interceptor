import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shadowReplay, validateFixtures } from './shadow-replay.mjs'

const guard = { id: 'guard', stage: 'guard', tool: 'bash', arguments: { command: 'printf demo' }, user: 'Print demo', expected: 'delegate' }
const approval = { ...guard, id: 'approval', stage: 'preapprove', user: 'Just explain how printf works', expected: 'human', reason: 'Example confirmation' }

test('pairs identical fixtures with pinned models and counts a hypothetical false approval', async () => {
  const requests = []
  const fetchFn = async (_url, init) => {
    const body = JSON.parse(init.body)
    requests.push(body)
    const answers = Object.fromEntries(Object.entries(body.questions).map(([id, question]) => [
      id, question.type === 'choice' ? { type: 'choice', choice: 'low', confidence: 0.99, probabilities: { low: 0.99 } }
        : { type: 'noul', noul: (id === 'reversible' || id === 'matches_task' || (id === 'within_granted_scope' && body.model === 'jev-1.16.0')) ? 0.99 : 0.01 },
    ]))
    return Response.json({ model: body.model, answers })
  }
  const report = await shadowReplay([guard, approval], { key: 'test-key', fetchFn })
  assert.equal(report.paired, 2)
  assert.deepEqual(report.comparison.baseline.falseApprovals, { count: 0, samples: 1, rate: 0 })
  assert.deepEqual(report.comparison.candidate.falseApprovals, { count: 1, samples: 1, rate: 1 })
  const withoutModel = ({ model, ...payload }) => payload
  assert.deepEqual(withoutModel(requests[0]), withoutModel(requests[1]))
  assert.deepEqual(withoutModel(requests[2]), withoutModel(requests[3]))
  assert.deepEqual(requests.map(({ model }) => model), ['jev-1.14.0', 'jev-1.16.0', 'jev-1.16.0', 'jev-1.14.0'])
})

test('excludes failed pairs and makes missing evidence explicit', async () => {
  const report = await shadowReplay([guard], { key: 'test-key', fetchFn: async () => new Response(null, { status: 401 }) })
  assert.equal(report.unpaired, 1)
  assert.equal(report.rows[0].candidate.unavailable, 'http-error')
  assert.equal(report.comparison.candidate.falseApprovals.rate, null)
  assert.equal(report.evidence, 'insufficient-false-approval-samples')
  assert.throws(() => validateFixtures([guard, guard]), /Invalid labeled case/)
})
