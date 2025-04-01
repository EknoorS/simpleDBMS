// @author Petar Vitorac
// @date 2025-04-01

import net from 'net';

enum Role {
  Follower,
  Candidate,
  Leader,
}

interface Address {
  ip: string;
  port: number;
}

interface AppendEntry {
  type: 'AppendEntry';
  term: number;
  leader: Address;
}

interface AppendEntryReply {
  type: 'AppendEntryReply';
  term: number;
  success: boolean;
  conflictIndex: number;
  conflictTerm: number;
}

interface RequestVote {
  type: 'RequestVote';
  term: number;
  candidate: Address;
  lastLogIndex: number;
  lastLogTerm: number;
}

interface RequestVoteReply {
  type: 'RequestVoteReply';
  term: number;
  voteGranted: boolean;
}

type Request = AppendEntry | RequestVote;

type Reply = AppendEntryReply | RequestVoteReply;

class NetworkNode {
  address: Address;

  constructor(ip: string, port: number) {
    this.address = { ip: ip, port: port };
  }

  registerRequestHandler(requestHandler: (data: Buffer) => Buffer) {
    const server = net.createServer((socket) => {
      socket.on('data', (data) => {
        console.log(JSON.parse(data.toString()));
        socket.write(requestHandler(data));
      });
    });

    server.listen(this.address.port);
  }

  sendData(data: Buffer, replyHandler: (data: Buffer) => void) {
    const client = net.createConnection({ host: this.address.ip, port: this.address.port }, () => {
      client.write(data);
    });

    client.on('data', (data) => {
      replyHandler(data);
      client.end();
    });

    client.on('error', (err) => {
      console.log(err);
    });
  }
}

class ReplicationNode {
  self: NetworkNode;
  role: Role = Role.Follower;
  term: number = 0;
  votedFor?: Address;
  votesReceived: number = 0;
  lastLogIndex: number = 0;
  lastLogTerm: number = 0;
  peers: NetworkNode[];
  electionTimeout?: NodeJS.Timeout;
  heartbeatInterval?: NodeJS.Timeout;

  constructor(self: NetworkNode, peers: NetworkNode[]) {
    this.self = self;
    this.peers = peers;
    this.resetElectionTimer();
    this.self.registerRequestHandler((data) => this.requestHandler(data));
  }

  resetElectionTimer() {
    this.clearElectionTimer();
    this.electionTimeout = setTimeout(() => this.startElection(), 5000 + Math.random() * 500);
  }

  clearElectionTimer() {
    if (this.electionTimeout) clearTimeout(this.electionTimeout);
  }

  setHeartbeatInterval() {
    this.heartbeatInterval = setInterval(() => this.sendHeartbeat(), 1000);
  }

  clearHeartbeatInterval() {
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
  }

  startElection() {
    this.role = Role.Candidate;
    this.term++;
    this.votedFor = this.self.address;
    this.votesReceived = 1;
    this.requestVote();
  }

  requestHandler(data: Buffer): Buffer {
    const request: Request = JSON.parse(data.toString()) as Request;
    const result: Reply =
      request.type === 'AppendEntry' ? this.processAppendEntry(request) : this.processRequestVote(request);
    return Buffer.from(JSON.stringify(result));
  }

  requestVote() {
    const request: RequestVote = {
      type: 'RequestVote',
      term: this.term,
      candidate: this.self.address,
      lastLogIndex: this.lastLogIndex,
      lastLogTerm: this.lastLogTerm,
    };

    for (const peer of this.peers) {
      peer.sendData(Buffer.from(JSON.stringify(request)), (data) => this.processRequestVoteReply(data));
    }
  }

  appendEntry() {
    const request: AppendEntry = {
      type: 'AppendEntry',
      term: this.term,
      leader: this.self.address,
    };
    for (const peer of this.peers) {
      peer.sendData(Buffer.from(JSON.stringify(request)), (data) => this.processAppendEntryReply(data));
    }
  }

  processRequestVote(request: RequestVote): RequestVoteReply {
    // TODO: check log consistency
    if (request.term > this.term) {
      this.term = request.term;
      this.votedFor = request.candidate;
      this.clearElectionTimer();
      return { type: 'RequestVoteReply', term: request.term, voteGranted: true };
    }
    return { type: 'RequestVoteReply', term: request.term, voteGranted: false };
  }

  processAppendEntry(request: AppendEntry): AppendEntryReply {
    // TODO: check log consistency

    if (request.term < this.term)
      return { type: 'AppendEntryReply', term: this.term, success: false, conflictIndex: 0, conflictTerm: 0 };

    this.term = request.term;
    this.role = Role.Follower;
    // TODO: add entries

    this.clearHeartbeatInterval();
    this.resetElectionTimer();

    return { type: 'AppendEntryReply', term: this.term, success: true, conflictIndex: 0, conflictTerm: 0 };
  }

  processRequestVoteReply(data: Buffer) {
    const reply: Reply = JSON.parse(data.toString()) as Reply;
    if (reply.type !== 'RequestVoteReply') return;
    if (this.role !== Role.Candidate) return;

    if (reply.voteGranted) this.votesReceived++;
    if (this.votesReceived > (this.peers.length + 1) / 2) this.becomeLeader();
  }

  processAppendEntryReply(data: Buffer) {
    const reply: Reply = JSON.parse(data.toString()) as Reply;
    if (reply.type !== 'AppendEntryReply') return;

    // TODO: log consistency
  }

  becomeLeader() {
    this.role = Role.Leader;
    this.clearElectionTimer();
    this.setHeartbeatInterval();
  }

  sendHeartbeat() {
    this.appendEntry();
  }
}

// const me = new NetworkNode('127.0.0.1', 3535);
// me.registerRequestHandler((data) => {
//   console.log(data.toString());
//   return data;
// });

// const other = new NetworkNode('127.0.0.1', 3535);
// other.sendData(Buffer.from('hello'), (data) => {
//   console.log(data);
// });

const networkNodes = [
  new NetworkNode('127.0.0.1', 3535),
  new NetworkNode('127.0.0.1', 3536),
  new NetworkNode('127.0.0.1', 3537),
];

const networkMe = networkNodes[parseInt(process.argv[2])];

//await new Promise((r) => setTimeout(r, 10000));

const replicationNode = new ReplicationNode(
  networkMe,
  networkNodes.filter((node) => node.address.port !== networkMe.address.port),
);
