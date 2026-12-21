// pm2 apps that live next to RADAR's web server. Only the Scout worker is here; the web app runs as it does today.
// On the server: pm2 start ecosystem.config.js --only radar-scout && pm2 save
module.exports = {
  apps: [
    {
      name: 'radar-scout',
      script: 'node_modules/.bin/tsx',
      args: '--env-file=.env.production scripts/scout.ts',
      cwd: __dirname,
      autorestart: true,
      max_restarts: 10,
      restart_delay: 60_000,
      kill_timeout: 10_000,
      env: { NODE_ENV: 'production' },
    },
  ],
};
