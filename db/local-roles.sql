-- Local and CI only: the roles Neon creates when its Data API is turned on.
create role anonymous nologin;
create role authenticated nologin;
create role authenticator login noinherit password 'local';
grant anonymous, authenticated to authenticator;
