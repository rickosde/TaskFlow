import { createHandler } from './handler.js'

Deno.serve(createHandler({
    appOrigin: Deno.env.get('APP_ORIGIN'),
    supabaseUrl: Deno.env.get('SUPABASE_URL'),
    publishableKey: Deno.env.get('TF_PUBLISHABLE_KEY'),
    serviceKey: Deno.env.get('TF_DATABASE_SECRET') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
    githubClientId: Deno.env.get('GITHUB_CLIENT_ID'),
    githubClientSecret: Deno.env.get('GITHUB_CLIENT_SECRET'),
    githubSlug: Deno.env.get('GITHUB_APP_SLUG'),
    encryptionKey: Deno.env.get('TF_TOKEN_KEY'),
    localDev: Deno.env.get('TF_ALLOW_LOCAL_DEV') === 'true'
}))
