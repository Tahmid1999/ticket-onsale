-- Dev passwords only; production roles get real secrets from the host.
CREATE ROLE to_owner LOGIN PASSWORD 'owner_dev_only';
CREATE ROLE to_app LOGIN PASSWORD 'app_dev_only';

CREATE DATABASE tickets OWNER to_owner;
CREATE DATABASE tickets_test OWNER to_owner;
