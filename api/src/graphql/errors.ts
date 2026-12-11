/** An error the app may see. Its message is a code, which the app puts into words. */
export class UserError extends Error {
  constructor(code: string) {
    super(code);
    this.name = 'UserError';
  }
}
