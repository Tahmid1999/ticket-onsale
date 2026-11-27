variable "zone_name" {
  description = "The Cloudflare zone that holds both records."
  type        = string
  default     = "tahmidalavi.com"
}

variable "vps_ip" {
  description = "IPv4 address of the VPS that was ordered by hand in Hostinger."
  type        = string

  validation {
    condition     = can(regex("^([0-9]{1,3}[.]){3}[0-9]{1,3}$", var.vps_ip))
    error_message = "vps_ip must be an IPv4 address."
  }
}

variable "deploy_public_key" {
  description = "Public half of the key GitHub Actions uses to reach the VPS."
  type        = string

  validation {
    condition     = can(regex("^ssh-(ed25519|rsa) ", var.deploy_public_key))
    error_message = "deploy_public_key must be an ssh-ed25519 or ssh-rsa public key."
  }
}
