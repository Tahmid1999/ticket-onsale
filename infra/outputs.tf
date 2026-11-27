output "api_host" {
  value = cloudflare_dns_record.api.name
}

output "web_host" {
  value = cloudflare_dns_record.web.name
}

output "ssh_key_id" {
  value = hostinger_vps_ssh_key.deploy.id
}

output "post_install_script_id" {
  value = hostinger_vps_post_install_script.bootstrap.id
}
