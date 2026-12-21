import { expect, it, vi } from 'vitest'
import worker, { type Env } from '../../feedback-worker/src/index'
import { sendFeedback } from '../main/feedback'

// Keep the real request and response boundary. Only KV and GitHub are local fakes.
it.each(['bug', 'feature'] as const)('delivers a %s from Helm through the Worker', async (type) => {
  const env: Env = {
    GITHUB_REPO: 'chase-codes/helm',
    GITHUB_TOKEN: 'test-only',
    CLIENT_KEY: 'client',
    RATE: { get: async () => null, put: async () => {} } as Env['RATE']
  }
  const url = 'https://github.com/chase-codes/helm/issues/42'
  const github = vi.fn<(target: string, init: RequestInit) => Promise<Response>>(async () =>
    Response.json({ number: 42, html_url: url }, { status: 201 })
  )
  const context = {
    version: '0.12.2',
    os: 'Windows',
    arch: 'x64',
    displays: 2,
    hasBibles: true,
    hasSongs: false
  }
  const result = await sendFeedback(
    { type, text: 'Slide transition', context },
    {
      endpoint: 'https://worker.example/v1/feedback',
      client: env.CLIENT_KEY,
      fetchFn: async (input, init) => worker.fetch(new Request(input, init), env, github)
    }
  )
  expect(result).toEqual({ ok: true, number: 42, url })
  expect(github).toHaveBeenCalledTimes(1)
  const [target, request] = github.mock.calls[0]
  expect(target).toBe('https://api.github.com/repos/chase-codes/helm/issues')
  expect(JSON.parse(request.body as string)).toMatchObject({
    title: 'Feedback: Slide transition',
    labels: ['feedback', type === 'bug' ? 'bug' : 'enhancement']
  })
})
