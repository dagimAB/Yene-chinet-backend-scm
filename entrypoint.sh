#!/bin/sh
echo "Running custom entrypoint script to resolve migration..."
npx prisma migrate resolve --rolled-back 20260814210000_add_admin_models || true
echo "Deploying prisma migrations..."
npx prisma migrate deploy
echo "Executing provided command: $@"
exec "$@"
