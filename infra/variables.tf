variable "zone_name" {
  description = "The Cloudflare zone that holds both records."
  type        = string
  default     = "tahmidalavi.com"
}

variable "vps_ip" {
  description = "IPv4 address of the box that runs the API."
  type        = string

  validation {
    condition     = can(regex("^([0-9]{1,3}[.]){3}[0-9]{1,3}$", var.vps_ip))
    error_message = "vps_ip must be an IPv4 address."
  }
}
