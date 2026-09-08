declare module "playwright" {
  export interface BrowserType { launch(...args: any[]): Promise<Browser> }
  export interface Browser {
    newContext(...args: any[]): Promise<BrowserContext>
    close(...args: any[]): Promise<void>
    isConnected(): boolean
  }
  export interface BrowserContext {
    newPage(...args: any[]): Promise<Page>
    close(...args: any[]): Promise<void>
    pages(): Page[]
    tracing: Tracing
    [key: string]: any
  }
  export interface Page {
    close(...args: any[]): Promise<void>
    context(): BrowserContext
    mainFrame(): Frame
    locator(...args: any[]): Locator
    opener(): Promise<Page | null>
    isClosed(): boolean
    [key: string]: any
  }
  export interface Frame { page(): Page; [key: string]: any }
  export interface Locator { [key: string]: any }
  export interface APIRequestContext { [key: string]: any }
  export interface Route { [key: string]: any }
  export interface Clock { [key: string]: any }
  export interface Tracing {
    start(...args: any[]): Promise<void>
    stop(...args: any[]): Promise<void>
  }
  export interface Download { [key: string]: any }
  export interface Response { [key: string]: any }
  export interface Request { [key: string]: any }
  export interface WebSocket { [key: string]: any }
  export interface Worker { [key: string]: any }
  export interface LaunchOptions { [key: string]: any }
  export interface BrowserContextOptions { [key: string]: any }
  export const chromium: BrowserType
  export const firefox: BrowserType
  export const webkit: BrowserType
}

declare module "playwright/test" {
  export const expect: any
}
