# infra

Terraform for the two DNS records and the two free Hostinger objects the deploy uses.

## What it manages, and what it does not

- Cloudflare, zone `tahmidalavi.com` (looked up by name):
  - `A tickets-api` pointing at the VPS, DNS only (no proxy);
  - `CNAME tickets` pointing at `cname.vercel-dns.com`, DNS only.
  - Nothing else in the zone is managed or imported. A plan that shows any other record is wrong: stop.
- Hostinger: a post-install script (`bootstrap.sh`: Docker, firewall open on 22, 80 and 443 only, SSH with keys only) and the deploy SSH key. Both just sit in the account.
- **The VPS itself is ordered by hand** in hPanel, and only its IPv4 address comes in as `vps_ip`. The Hostinger provider (0.1.23) has no data source for an existing VPS, and its `hostinger_vps` resource orders and bills a new server, with destroy cancelling the subscription. Nothing here can spend money.
- To use the script on a fresh VPS, pick it as the post-install script when ordering, or run `bash bootstrap.sh` over SSH once. It is safe to run twice.
- State is local (`terraform.tfstate`, gitignored). Keep a copy outside the repo after every apply.

## The deploy user

`bootstrap.sh` turns SSH password logins off, so log in with your key once before it runs (or before you run it by hand). The deploy workflow logs in as `VPS_USER` with the deploy key and runs `docker compose`; that user is made by hand, once:

```sh
adduser --disabled-password --gecos '' deploy
usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
install -m 600 -o deploy -g deploy /dev/null /home/deploy/.ssh/authorized_keys
# paste the public half of the deploy key into /home/deploy/.ssh/authorized_keys
chown -R deploy:deploy /srv/ticket-onsale
sudo -u deploy git clone <repo url> /srv/ticket-onsale/repo
```

- The docker group is as good as root on this box, so this user is for the deploy and nothing else: no sudo, no other keys.
- `/srv/ticket-onsale` belongs to it: the repo clone and the two env files (`db.env`, `.env`, both `chmod 600`) that `deploy.sh` reads.
- Set the workflow secrets `VPS_USER=deploy`, `VPS_HOST`, `VPS_DEPLOY_KEY` (private half) and `VPS_KNOWN_HOSTS` (`ssh-keyscan` output, checked against the console).

## Steps

1. Create the tokens yourself and never paste them anywhere but your shell:
   - Cloudflare: an API token with `Zone > DNS > Edit` and `Zone > Zone > Read`, limited to `tahmidalavi.com`.
   - Hostinger: an API token from hPanel.
2. In this folder:

   ```sh
   export HOSTINGER_API_TOKEN=...
   export CLOUDFLARE_API_TOKEN=...
   cp terraform.tfvars.example terraform.tfvars   # set vps_ip and deploy_public_key
   terraform init
   terraform plan -out plan.tfplan
   ```

3. Read the plan before applying. Expect exactly four resources to add: two `cloudflare_dns_record`, one `hostinger_vps_post_install_script`, one `hostinger_vps_ssh_key`. Nothing to change or destroy.
4. `terraform apply plan.tfplan`, then copy `terraform.tfstate` somewhere outside the repo.
5. Check both records from two resolvers:

   ```sh
   dig +short A tickets-api.tahmidalavi.com @1.1.1.1
   dig +short A tickets-api.tahmidalavi.com @8.8.8.8
   dig +short CNAME tickets.tahmidalavi.com @1.1.1.1
   dig +short CNAME tickets.tahmidalavi.com @8.8.8.8
   ```

   The first pair must print the VPS address, the second `cname.vercel-dns.com.`. Then look at the zone in the Cloudflare dashboard and confirm nothing else changed.

## Checks without tokens

```sh
terraform fmt -check
terraform init -backend=false
terraform validate
```
