/** A typical client that waits and picks again after a failure. */
export class Unavailable extends Error {}

export interface Attempt {
  host: string
  ok: boolean
}

export interface Clock {
  wait(ms: number): Promise<void>
}

export class Pool {
  private at = 0
  readonly log: Attempt[] = []
  readonly hosts: string[]

  // Node's type stripping cannot handle parameter properties, so assign it directly.
  constructor(hosts: string[]) {
    this.hosts = hosts
  }

  /** Cycles in order, returning to the first host after the last. */
  next(): string {
    if (this.hosts.length === 0) throw new Unavailable("No hosts are available")
    const host = this.hosts[this.at % this.hosts.length]
    this.at++
    return host
  }
}

export class Client {
  readonly pool: Pool
  readonly send: (host: string, path: string) => Promise<string>
  readonly clock: Clock
  readonly tries: number

  constructor(
    pool: Pool,
    send: (host: string, path: string) => Promise<string>,
    clock: Clock,
    tries = 3,
  ) {
    this.pool = pool
    this.send = send
    this.clock = clock
    this.tries = tries
  }

  /** Doubles the wait after each failure and retries with another host. */
  async get(path: string): Promise<string> {
    let wait = 10
    let last: unknown
    for (let i = 0; i < this.tries; i++) {
      const host = this.pool.next()
      try {
        const body = await this.send(host, path)
        this.pool.log.push({ host, ok: true })
        return body
      } catch (e) {
        last = e
        this.pool.log.push({ host, ok: false })
        if (i < this.tries - 1) {
          await this.clock.wait(wait)
          wait *= 2
        }
      }
    }
    throw new Unavailable(`Failed after ${this.tries} attempts: ${String(last)}`)
  }
}
