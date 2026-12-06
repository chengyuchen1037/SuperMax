/**
 * Minimal ambient declarations for the dsh host APIs SuperMax touches.
 *
 * The real packages are peer dependencies resolved from the running dsh
 * installation at load time; these declarations cover the host API surface
 * used by SuperMax so the project type-checks standalone.
 */

declare module '@deepseek-ai/dsh-llm' {
  export interface TextBlock { type: 'text'; text: string }
  export type ContentBlock = TextBlock | { type: string; [k: string]: unknown }
  export interface MessageSource { kind: string; form?: 'notice' | string; summary?: string; [k: string]: unknown }
  export interface UserMessage { readonly id: string; readonly role: 'user'; readonly content: readonly ContentBlock[]; readonly source: MessageSource }
  export function createUserMessage(input: { content: ContentBlock[]; source: MessageSource }): UserMessage
  export function boundContextSummary(text: string): string
}

declare module '@deepseek-ai/dsh-tools' {
  export function defineTool(options: unknown): unknown
}

declare module '@deepseek-ai/cordis' {
  export class Service {}
}

/** Host-side shapes (structural, only what SuperMax reads). */
declare namespace Dsh {
  interface ModelSelection { provider: string; model: string; reasoningEffort?: string }

  interface SessionHeader { origin?: string; id?: string }
  interface Session {
    readonly id?: string
    readonly header?: SessionHeader
    append(type: string, data: unknown): void
  }

  interface AgentModel {
    current(): Readonly<ModelSelection> | undefined
    select(selection: Readonly<ModelSelection>): void
  }

  interface Agent {
    readonly session: Session
    readonly model: AgentModel
    readonly status?: 'idle' | 'running'
    steer(message: unknown): void
    inject(message: unknown): void
  }

  interface SessionEvent { type: string; seq?: number; data?: any }

  interface ProjectionHandle<S> { stateOf(session: Session): S }

  interface CommandResult { kind: 'success' | 'error'; text: string }
  interface CommandContext { agent: Agent; rawInput: string; attachments?: unknown[] }

  interface ReasoningEffortInfo { id: string }
  interface ResolvedModelInfo { reasoning?: { efforts: ReasoningEffortInfo[]; defaultEffort?: string } }

  /** The subset of the cordis Context used by the server half. */
  interface Context {
    logger: { info(...a: unknown[]): void; warn(...a: unknown[]): void; debug?(...a: unknown[]): void }
    effect(fn: () => () => void, label?: string): void
    on(event: string, listener: (...args: any[]) => any, options?: { prepend?: boolean }): () => void
    get(name: string): any
    inject(names: string[], fn: (ctx: any) => void): void
    sessionProjections: { register<S>(def: unknown): Promise<ProjectionHandle<S>> }
    llm: { resolveModelInfo(provider: string, model: string, signal?: AbortSignal): Promise<ResolvedModelInfo | undefined> }
    agents: { turnBoundaryOf(session: Session): { openTurnStartSeq: number | null }; get?(id: string | undefined): Agent | undefined }
    tools: { guard(fn: (exec: any) => unknown): () => void; register(def: unknown, options?: unknown): void }
    systemPrompt: { section(def: unknown): void; context?(def: unknown): void }
  }
}
