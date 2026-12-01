terraform {
  required_version = ">= 1.9"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "5.29.0"
    }
  }
}

# The token comes from the environment only: CLOUDFLARE_API_TOKEN.
provider "cloudflare" {}

# The API runs on a box that already serves other things and is not managed here; only
# its address comes in, as a variable. Nothing in this folder can order or pay for anything.

data "cloudflare_zone" "main" {
  filter = {
    name = var.zone_name
  }
}

# Only these two records are managed. Everything else in the zone is left alone and
# never imported. Both are DNS-only: the box's nginx holds the API host's certificate,
# and Vercel serves the web host.
resource "cloudflare_dns_record" "api" {
  zone_id = data.cloudflare_zone.main.zone_id
  name    = "tickets-api.${var.zone_name}"
  type    = "A"
  content = var.vps_ip
  ttl     = 300
  proxied = false
  comment = "ticket-onsale API (nginx, then Caddy, on the box)"
}

resource "cloudflare_dns_record" "web" {
  zone_id = data.cloudflare_zone.main.zone_id
  name    = "tickets.${var.zone_name}"
  type    = "CNAME"
  content = "cname.vercel-dns.com"
  ttl     = 300
  proxied = false
  comment = "ticket-onsale web (Vercel)"
}
