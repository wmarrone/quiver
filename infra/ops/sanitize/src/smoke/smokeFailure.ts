export class SmokeFailure extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SmokeFailure'
  }
}
