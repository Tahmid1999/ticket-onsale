output "api_host" {
  value = cloudflare_dns_record.api.name
}

output "web_host" {
  value = cloudflare_dns_record.web.name
}
