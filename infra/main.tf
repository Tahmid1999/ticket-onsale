terraform {
  required_version = ">= 1.9"

  required_providers {
    hostinger = {
      source  = "hostinger/hostinger"
      version = "0.1.23"
    }
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "5.29.0"
    }
  }
}

# Tokens come from the environment only: HOSTINGER_API_TOKEN and CLOUDFLARE_API_TOKEN.
provider "hostinger" {}
provider "cloudflare" {}

# The Hostinger provider has no way to read an existing VPS, and its hostinger_vps
# resource orders and bills a new one (destroy cancels the subscription). So the VPS
# is ordered by hand and only its address comes in here, as a variable. What is
# managed on the Hostinger side costs nothing: a script and a key stored in the account.
resource "hostinger_vps_post_install_script" "bootstrap" {
  name    = "ticket-onsale bootstrap"
  content = file("${path.module}/bootstrap.sh")
}

resource "hostinger_vps_ssh_key" "deploy" {
  name = "ticket-onsale deploy"
  key  = var.deploy_public_key
}

data "cloudflare_zone" "main" {
  filter = {
    name = var.zone_name
  }
}

# Only these two records are managed. Everything else in the zone is left alone and
# never imported. Both are DNS-only: Caddy gets its own certificate for the API host,
# and Vercel serves the web host.
resource "cloudflare_dns_record" "api" {
  zone_id = data.cloudflare_zone.main.zone_id
  name    = "tickets-api.${var.zone_name}"
  type    = "A"
  content = var.vps_ip
  ttl     = 300
  proxied = false
  comment = "ticket-onsale API (Caddy on the VPS)"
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
