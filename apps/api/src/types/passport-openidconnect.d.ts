declare module 'passport-openidconnect' {
  const OpenIDConnectStrategy: new (
    options: {
      issuer: string
      authorizationURL: string
      tokenURL: string
      userInfoURL?: string
      clientID: string
      clientSecret?: string
      callbackURL: string
      scope?: string
    },
    verify: (
      issuer: string,
      profile: unknown,
      done: (err: unknown, user?: unknown) => void,
    ) => void,
  ) => { name: string }
  export = OpenIDConnectStrategy
}
