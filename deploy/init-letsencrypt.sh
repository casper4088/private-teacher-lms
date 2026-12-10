#!/bin/sh
# First-time Let's Encrypt certificate.
# Usage: DOMAIN=lms.domain.uz EMAIL=admin@domain.uz ./deploy/init-letsencrypt.sh
set -eu
: "${DOMAIN:?DOMAIN kerak}"
: "${EMAIL:?EMAIL kerak}"
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"
LIVE="/etc/letsencrypt/live/${DOMAIN}"

echo "1) Vaqtinchalik self-signed sertifikat (nginx ishga tushishi uchun)"
$COMPOSE run --rm --entrypoint sh certbot -c "mkdir -p '$LIVE' && \
  openssl req -x509 -nodes -newkey rsa:2048 -days 1 -keyout '$LIVE/privkey.pem' \
  -out '$LIVE/fullchain.pem' -subj /CN=localhost"
$COMPOSE up -d nginx

echo "2) Let's Encrypt sertifikatini olish"
$COMPOSE run --rm --entrypoint sh certbot -c "mv '$LIVE' '$LIVE.selfsigned'"
$COMPOSE run --rm --entrypoint certbot certbot certonly --webroot -w /var/www/certbot \
  -d "$DOMAIN" --email "$EMAIL" --agree-tos --no-eff-email
$COMPOSE exec nginx nginx -s reload
echo "SSL tayyor: https://$DOMAIN"
