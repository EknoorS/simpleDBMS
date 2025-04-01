import net from 'net';

enum Role {
  Follower,
  Candidate,
  Leader,
}

class NetworkNode {
  ip: string;
  port: number;

  constructor(ip: string, port: number) {
    this.ip = ip;
    this.port = port;
  }

  registerRequestHandler(requestHandler: (data: Buffer) => Buffer) {
    const server = net.createServer((socket) => {
      socket.on('data', (data) => {
        socket.write(requestHandler(data));
      });
    });

    server.listen(this.port, '127.0.0.1');
  }

  sendData(data: Buffer, replyHandler: (data: Buffer) => void) {
    const client = net.createConnection({ host: this.ip, port: this.port }, () => {
      client.write(data);
    });

    client.on('data', (data) => {
      replyHandler(data);
      client.end();
    });
  }
}

class ReplicationNode {
  self: NetworkNode;
  role: Role = Role.Follower;
  term: number = 0;
  votedFor?: NetworkNode;
  votesReceived: number = 0;
  log: string[] = [];
  peers: NetworkNode[];
  electionTimeout?: NodeJS.Timeout;
  heartbeatInterval?: NodeJS.Timeout;

  constructor(self: NetworkNode, peers: NetworkNode[]) {
    this.self = self;
    this.peers = peers;
    this.resetElectionTimer();
  }

  resetElectionTimer() {
    this.clearElectionTimer();
    this.electionTimeout = setTimeout(() => this.startElection(), 500 + Math.random() * 500);
  }

  clearElectionTimer() {
    if (this.electionTimeout) clearTimeout(this.electionTimeout);
  }

  setHeartbeatInterval() {
    this.heartbeatInterval = setInterval(() => this.sendHeartbeat(), 100);
  }

  clearHeartbeatInterval() {
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
  }

  startElection() {
    this.role = Role.Candidate;
    this.term++;
    this.votedFor = this.self;
    this.votesReceived = 1;
    for (const peer of this.peers) {
      this.requestVote();
    }
  }

  requestVote() {}

  appendEntry() {}

  processRequestVote() {}

  processAppendEntry() {
    // TODO
    // ...

    this.resetElectionTimer();
  }

  processRequestVoteReply() {
    // TODO
    // ...

    if (this.votesReceived > (this.peers.length + 1) / 2) this.becomeLeader();
  }

  processAppendEntryReply() {}

  becomeLeader() {
    this.role = Role.Leader;
    this.setHeartbeatInterval();
  }

  sendHeartbeat() {
    for (const peer of this.peers) this.appendEntry();
  }
}
