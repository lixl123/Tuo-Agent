/**
 * Smoke test: runs the pi SDK exactly like the desktop app does and prints the
 * normalized event flow. Useful to verify credentials/model without the UI.
 *
 *   node scripts/smoke-test.mjs "say hi"
 */
import { createAgentSession } from '@earendil-works/pi-coding-agent'

const prompt = process.argv.slice(2).join(' ') || 'Reply with the single word: ready'

const { session } = await createAgentSession({ cwd: process.cwd() })

try {
  await session.bindExtensions({})
  console.log('model:', session.model?.provider + '/' + session.model?.id)
  console.log('tools:', session.getActiveToolNames().join(', '))

  session.subscribe((event) => {
    switch (event.type) {
      case 'message_update': {
        const delta = event.assistantMessageEvent
        if (delta.type === 'text_delta') process.stdout.write(delta.delta)
        break
      }
      case 'tool_execution_start':
        console.log(`\n[tool: ${event.toolName}]`, JSON.stringify(event.args).slice(0, 200))
        break
      case 'agent_settled':
        console.log('\n[settled] aborted =', event.aborted)
        break
      case 'auto_retry_start':
        console.log('[retry]', event.errorMessage)
        break
      default:
        break
    }
  })

  await session.prompt(prompt)
} finally {
  session.dispose()
}
