# Installation instructions

```bash
npm ci
```

### Ollama

[https://ollama.com/download/linux](https://ollama.com/download/linux)
MacOS: `brew install ollama`

# Running

Run the following command in the repository root

```bash
npm run server
```

If you want to configure more options, such as replication:

```bash
npm run server -- databaseFileName httpPort knownAs repPort [peerIp1 peerPort1 peerIp2 peerPort2 ...]
```

with

- `databaseFileName` the name of the database file (`database.db` by default)
- `httpPort` the web server port (`3000` by default)
- `knownAs` the IP or hostname by which it is known to the replication peers (`localhost` by default)
- `repPort` the port where the replication peers connect (`3001` by default)
- `peerIpX` the IP of the X-th replication peer
- `peerPortX` the `repPort` configured on the X-th replication peer
