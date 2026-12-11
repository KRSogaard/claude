import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'agent-sidebar',
  component: 'Pane',
  requestId: 'agent-sidebar',
  props: {
    title: 'Agents',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const BAND_PROPS = {
  hasSurvey: false,
  isWorking: false,
  maxRows: 10,
  bodyColumns: 100,
  scroll: { offset: 0, bodyRows: 10 },
}

const REVIEWER = {
  id: 'agent-1',
  type: 'code-reviewer',
  description: 'Review the diff',
  status: 'running',
}

test('a started subagent is listed in the pane and named in the banner', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  on('command.register', () => ({ value: { command: 'agents-sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.list', () => ({ value: [REVIEWER] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine band</Text>
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const row = await pane.find({ type: 'Text', text: /Review the diff/ })
  expect(row?.text).toContain('running')
  await pane.unmount()

  const onSubagent = await $.ui.mount({
    plugin: 'agent-sidebar',
    component: 'AbovePrompt',
    surface: 'terminal',
    props: { ...BAND_PROPS, view: { agentId: 'agent-1' } },
  })
  const banner = await onSubagent.find({ type: 'Text', text: /VIEWING SUBAGENT/ })
  expect(banner?.text).toContain('code-reviewer – Review the diff')
  await onSubagent.unmount()

  const onMain = await $.ui.mount({
    plugin: 'agent-sidebar',
    component: 'AbovePrompt',
    surface: 'terminal',
    props: { ...BAND_PROPS, view: {} },
  })
  expect(await onMain.find({ type: 'Text', text: /VIEWING SUBAGENT/ })).toBeUndefined()
  expect((await onMain.find({ type: 'Text', text: /engine band/ }))?.text).toBe('engine band')
  await onMain.unmount()
})

test('a subagent that finishes leaves the pane', async ($, on) => {
  let live = [REVIEWER]
  const clock = mock.clock(on, { now: 1_000_000 })
  on('command.register', () => ({ value: { command: 'agents-sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.list', () => ({ value: live }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  live = []
  await $.command.run({ command: 'agents-sidebar', args: '' })

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await pane.find({ type: 'Text', text: /Review the diff/ })).toBeUndefined()
  await pane.unmount()
})

const MINUTE = 60 * 1000

test('the pane shows the skills an agent used and what it does now', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  on('command.register', () => ({ value: { command: 'agents-sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.list', () => ({ value: [REVIEWER] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Skill', skill: 'code-review', agentId: 'agent-1' })
  await $.tool.call({ tool: 'Skill', skill: 'code-review', agentId: 'agent-1' })
  await $.tool.call({ tool: 'Bash', command: 'dotnet test\nmore', agentId: 'agent-1' })

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await pane.find({ type: 'Text', text: /skills:/ }))?.text).toContain('code-review ×2')
  expect((await pane.find({ type: 'Text', text: /now:/ }))?.text).toContain('Bash: dotnet test')
  await pane.unmount()
})

test('the main agent is reminded once about a subagent left open', async ($, on) => {
  const reviewerIdle = { ...REVIEWER, status: 'idle' }
  const clock = mock.clock(on, { now: 1_000_000 })
  on('command.register', () => ({ value: { command: 'agents-sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.list', () => ({ value: [reviewerIdle] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const early = await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(early.context).toBeUndefined()

  await clock.advance(6 * MINUTE)
  const reminded = await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(reminded.context?.[0]).toContain('id agent-1')
  expect(reminded.context?.[0]).toContain('TaskStop')

  const right = await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(right.context).toBeUndefined()

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await pane.find({ type: 'Text', text: /still open/ }))?.text).toContain('main agent reminded')
  await pane.unmount()
})

test('a pop-up says when a subagent finishes', async ($, on) => {
  let live = [REVIEWER]
  const toasts: string[] = []
  const clock = mock.clock(on, { now: 1_000_000 })
  on('command.register', () => ({ value: { command: 'agents-sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_, e) => {
    toasts.push(String((e as unknown as { text: string }).text))
    return { value: undefined }
  })
  on('agent.list', () => ({ value: live }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  live = [{ ...REVIEWER, status: 'completed' }]
  await $.command.run({ command: 'agents-sidebar', args: '' })

  expect(toasts).toContain('✓ code-reviewer finished: Review the diff')
})

test('an agent row shows its activity and the worktree it works in', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  on('command.register', () => ({ value: { command: 'agents-sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.list', () => ({ value: [REVIEWER] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  let release = () => {}
  on('tool.call', () => new Promise(resolve => (release = () => resolve({ result: {} }))))

  await $.session.start({ cwd: '/home/me/repo', surface: 'terminal', isInteractive: true })
  const running = $.tool.call({
    tool: 'Bash',
    command: 'cd /home/me/repo/.claude/worktrees/feature-x && dotnet test',
    agentId: 'agent-1',
  })
  await new Promise(resolve => setTimeout(resolve, 20))

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await pane.find({ key: 'view-agent-1' }))?.text).toContain('· testing ·')
  expect((await pane.find({ type: 'Text', text: /folder:/ }))?.text).toContain('.claude/worktrees/feature-x')
  await pane.unmount()
  release()
  await running
})

test('an agent started by another agent is shown under it', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  const child = { id: 'agent-2', type: 'Explore', description: 'Find callers', status: 'running', parentId: 'agent-1' }
  on('command.register', () => ({ value: { command: 'agents-sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.list', () => ({ value: [REVIEWER, child] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await pane.find({ key: 'view-agent-2' }))?.text).toMatch(/^ {2}└ ● Explore/)
  expect((await pane.find({ key: 'view-agent-1' }))?.text).toMatch(/^● code-reviewer/)
  await pane.unmount()
})

test('a background command is listed while it runs and marked when it ends', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  on('command.register', () => ({ value: { command: 'agents-sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bash-7' } }))
  mock.session(on)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'dotnet test App.slnx', run_in_background: true })

  const running = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await running.find({ type: 'Text', text: /testing ·/ }))?.text).toContain('●')
  expect(await running.find({ type: 'Text', text: /dotnet test App.slnx/ })).toBeDefined()
  await running.unmount()

  await $.session.append({
    message: { type: 'user', content: [{ type: 'text', text: '<task-notification><task-id>bash-7</task-id><status>completed</status></task-notification>' }] },
    door: 'delivery',
    origin: { kind: 'task-notification' },
  } as never)

  const ended = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ended.find({ type: 'Text', text: /testing ·/ }))?.text).toContain('✓')
  await ended.unmount()
})

const EXPLORER = { id: 'agent-2', type: 'Explore', description: 'Fix callers', status: 'running' }

function standardEngine(on: Parameters<Parameters<typeof test>[1]>[1], live: unknown[]) {
  mock.clock(on, { now: 1_000_000 })
  mock.session(on)
  on('command.register', () => ({ value: { command: 'agents-sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('agent.list', () => ({ value: live }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
}

test('two running agents editing the same file are flagged on both rows', async ($, on) => {
  standardEngine(on, [REVIEWER, EXPLORER])
  on('tool.call', () => ({ result: {} }))

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Edit', file_path: '/repo/src/Lease.cs', old_string: 'a', new_string: 'b', agentId: 'agent-1' })
  await $.tool.call({ tool: 'Edit', file_path: '/repo/src/Lease.cs', old_string: 'b', new_string: 'c', agentId: 'agent-2' })

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await pane.find({ type: 'Text', text: /files:/ }))?.text).toContain('Lease.cs')
  expect((await pane.find({ type: 'Text', text: /same file as Explore/ }))?.text).toContain('Lease.cs')
  expect((await pane.find({ type: 'Text', text: /same file as code-reviewer/ }))?.text).toContain('Lease.cs')
  await pane.unmount()
})

test('three builds or tests at once raise the memory warning', async ($, on) => {
  standardEngine(on, [])
  let id = 0
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: `bash-${++id}` } }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'dotnet build A.slnx', run_in_background: true })
  await $.tool.call({ tool: 'Bash', command: 'dotnet test B.slnx', run_in_background: true })

  const two = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await two.find({ type: 'Text', text: /memory risk/ })).toBeUndefined()
  await two.unmount()

  await $.tool.call({ tool: 'Bash', command: 'dotnet test C.slnx', run_in_background: true })
  const three = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await three.find({ type: 'Text', text: /memory risk/ }))?.text).toContain('3 builds/tests at once')
  await three.unmount()
})

test('test results show for a normal run and for a background run', async ($, on) => {
  standardEngine(on, [REVIEWER])
  on('fs.read', () => ({ value: 'Failed!  - Failed:     3, Passed:   412, Skipped:     0, Total:   415, Duration: 9 s' }))
  on('tool.call', (_, e) =>
    (e as unknown as { run_in_background?: boolean }).run_in_background === true
      ? { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bash-9' } }
      : { result: { stdout: 'Passed!  - Failed:     0, Passed:    40, Skipped:     0, Total:    40', stderr: '', interrupted: false } },
  )

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'dotnet test Unit.slnx', agentId: 'agent-1' })
  await $.tool.call({ tool: 'Bash', command: 'dotnet test All.slnx', run_in_background: true })
  await $.session.append({
    message: {
      type: 'user',
      content: [{ type: 'text', text: '<task-notification><task-id>bash-9</task-id><output-file>/tmp/bash-9.output</output-file><status>completed</status></task-notification>' }],
    },
    door: 'delivery',
    origin: { kind: 'task-notification' },
  } as never)

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const results = (await pane.findAll({ type: 'Text', text: /tests:/ })).map(found => found.text)
  expect(results.some(text => text.includes('✓ 40 passed'))).toBe(true)
  expect(results.some(text => text.includes('✗ 3 failed of 415'))).toBe(true)
  await pane.unmount()
})

test('a finished agent in view shows the first line of its answer', async ($, on) => {
  const live = [{ ...REVIEWER, status: 'completed' }]
  standardEngine(on, live)
  on('turn.complete', () => ({ text: '' }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.turn.complete({ turnId: 't1', answer: '3 blockers found in the review\nDetails follow', durationMs: 10, isAborted: false, agentId: 'agent-1' } as never)

  const pane = await $.ui.mount({ ...PANE, props: { ...PANE.props, view: { agentId: 'agent-1' } }, surface: 'terminal' })
  expect((await pane.find({ type: 'Text', text: /→/ }))?.text).toContain('3 blockers found in the review')
  await pane.unmount()
})

test('a background server is listed with its port', async ($, on) => {
  standardEngine(on, [])
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bash-5' } }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'dotnet run --project Api --urls http://localhost:8123', run_in_background: true })

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await pane.find({ type: 'Text', text: /server :8123/ }))?.text).toContain('●')
  expect(await pane.find({ type: 'Text', text: /memory risk/ })).toBeUndefined()
  await pane.unmount()
})

test('clicking the quiet line asks the main agent whether to close that subagent', async ($, on) => {
  const submitted: string[] = []
  const clock = mock.clock(on, { now: 1_000_000 })
  on('command.register', () => ({ value: { command: 'agents-sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('agent.list', () => ({ value: [REVIEWER] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)
    return { text: e.text }
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(10 * MINUTE)

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await pane.press({ key: 'quiet-agent-1' })
  await pane.unmount()

  expect(submitted).toHaveLength(1)
  expect(submitted[0]).toContain('id agent-1')
  expect(submitted[0]).toContain('safe to close')
  expect(submitted[0]).toContain('TaskStop')
})

test('the tmux tab is named claude: repo:branch, follows a branch switch, comes back when lost and is handed back at the end', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  let branch = 'speaking-mode'
  let windowName = 'claude'
  const renames: string[] = []
  const tmux: string[][] = []
  on('env.get', (_, e) => ({ value: e.name === 'TMUX_PANE' ? '%7' : undefined }))
  on('session.cwd', () => ({ value: '/work/AgentParley-wts/voice' }))
  on('process.run', (_, e) => {
    const [cmd, ...args] = e.argv
    const answer = (exitCode: number, stdout: string) => ({ value: { exitCode, stdout, stderr: '' } })
    if (cmd === 'tmux') {
      tmux.push(args)
      if (args[0] === 'display-message') {
        return answer(0, `${windowName}\n`)
      }
      if (args[0] === 'rename-window') {
        windowName = args[3]
        renames.push(windowName)
      }
      return answer(0, '')
    }
    const joined = args.join(' ')
    if (joined === 'rev-parse --path-format=absolute --git-common-dir') {
      return answer(0, '/work/AgentParley/.git\n')
    }
    if (joined === 'branch --show-current') {
      return answer(0, `${branch}\n`)
    }
    return answer(128, '')
  })
  on('command.register', () => ({ value: { command: 'agents-sidebar' } }))
  on('agent.list', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('tool.call', () => ({ result: {} }))

  await $.session.start({ cwd: '/work/AgentParley-wts/voice', surface: 'terminal', isInteractive: true })
  expect(renames).toEqual(['claude: AgentParley:speaking-mode'])

  await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(renames.length).toBe(1)

  branch = 'main'
  await $.tool.call({ tool: 'Bash', command: 'git checkout main' })
  expect(renames[1]).toBe('claude: AgentParley:main')

  windowName = 'claude'
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(renames[2]).toBe('claude: AgentParley:main')

  await $.session.end({ reason: 'prompt_input_exit', sessionId: 's1' })
  expect(tmux[tmux.length - 1]).toEqual(['set-option', '-w', '-t', '%7', 'automatic-rename', 'on'])
})
