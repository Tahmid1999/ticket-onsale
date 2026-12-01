# infra

Terraform for the two DNS records, and the steps that get a shared box ready for `deploy.sh`.

## What it manages, and what it does not

- Cloudflare, zone `tahmidalavi.com` (looked up by name):
  - `A tickets-api` pointing at the box, DNS only (no proxy);
  - `CNAME tickets` pointing at `cname.vercel-dns.com`, DNS only.
  - Nothing else in the zone is managed or imported. A plan that shows any other record is wrong: stop.
- The box is not managed here. It already runs other services behind its own nginx, so only its IPv4 address comes in as `vps_ip`, and nothing in this folder can order or pay for anything.
- State is local (`terraform.tfstate`, gitignored). Keep a copy outside the repo after every apply.

## Steps

1. Create the token yourself and never paste it anywhere but your shell: a Cloudflare API token with `Zone > DNS > Edit` and `Zone > Zone > Read`, limited to `tahmidalavi.com`.
2. In this folder:

   ```sh
   export CLOUDFLARE_API_TOKEN=...
   cp terraform.tfvars.example terraform.tfvars   # set vps_ip
   terraform init
   terraform plan -out plan.tfplan
   ```

3. Read the plan before applying. Expect exactly two resources to add, both `cloudflare_dns_record`. Nothing to change or destroy.
4. `terraform apply plan.tfplan`, then copy `terraform.tfstate` somewhere outside the repo.
5. Check both records from two resolvers:

   ```sh
   dig +short A tickets-api.tahmidalavi.com @1.1.1.1
   dig +short A tickets-api.tahmidalavi.com @8.8.8.8
   dig +short CNAME tickets.tahmidalavi.com @1.1.1.1
   dig +short CNAME tickets.tahmidalavi.com @8.8.8.8
   ```

   The first pair must print the box's address, the second `cname.vercel-dns.com.`. Then look at the zone in the Cloudflare dashboard and confirm nothing else changed.

## The box

The API shares a box with other services, so the stack fits around them instead of owning it:

- The box's nginx ends TLS for `tickets-api` and proxies to Caddy on `127.0.0.1:8180`. Caddy spreads requests over the two API replicas. Nothing of ours listens on a public port, so the firewall is left as it is.
- Every container has a CPU ceiling (5.25 cores in all, reached only during a race) and a memory ceiling (about 2.7 GB in all), so a race cannot starve the box's other services.
- Do not run a fresh-server script here: resetting the firewall or SSH settings would cut off the other services and their users.

Once the A record resolves to the box, as root, from a checkout of this repo:

```sh
sh deploy/host/install.sh
```

It installs Compose v2 if `docker compose` is missing, adds one nginx site (tested before it goes live; a rejected file is rolled back), gets the certificate with the box's certbot, and creates `/srv/ticket-onsale`. `deploy/host/uninstall.sh` removes the stack, that site, its certificate and nothing else.

### The deploy user

The deploy workflow logs in as `VPS_USER` with the deploy key and runs `docker compose`; that user is made by hand, once:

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
- `/srv/ticket-onsale` belongs to it: the repo clone and the two env files (`db.env`, `.env`, both `chmod 600`) that `deploy.sh` reads. See `deploy/production.env.example`.
- Set the workflow secrets `VPS_USER=deploy`, `VPS_HOST`, `VPS_DEPLOY_KEY` (private half) and `VPS_KNOWN_HOSTS` (`ssh-keyscan` output, checked against a login you trust).

## Checks without tokens

```sh
terraform fmt -check
terraform init -backend=false
terraform validate
```
