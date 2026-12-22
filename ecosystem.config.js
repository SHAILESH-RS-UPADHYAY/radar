// pm2 apps that live next to RADAR's web server. Only the Recon worker (internal name: scout) is here; the web app
// runs as it does today.
// On the server: pm2 start ecosystem.config.js --only radar-scout && pm2 save
// One node process loads the TypeScript through tsx (a dependency, so npm ci always installs it). The interpreter is
// set on purpose: left out, pm2 runs a .ts file with bun or Node's type stripping, and neither reads the @/ paths.
// pm2 restart keeps the script and interpreter from the first start: after changing them here, run
// pm2 delete radar-scout && pm2 start ecosystem.config.js --only radar-scout && pm2 save
// scripts/check-workers.mjs checks this entry in CI and before every deploy restarts anything.
module.exports = {
  apps: [
    {
      name: 'radar-scout',
      script: 'scripts/recon.ts',
      interpreter: 'node',
      interpreter_args: '--env-file=.env.production --import tsx',
      cwd: __dirname,
      autorestart: true,
      max_restarts: 10,
      restart_delay: 60_000,
      kill_timeout: 10_000,
      env: { NODE_ENV: 'production' },
    },
  ],
};
