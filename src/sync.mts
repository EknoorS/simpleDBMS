// @author Petar Vitorac
// @date 2025-04-20

import net from 'net';
import assert from 'node:assert';
import type { Database, Log } from './simpledbms.mjs';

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
  prefixLogIndex: number;
  prefixLogTerm: number;
  commitIndex: number;
  suffixLog: ReplicationEntry[];
}

interface AppendEntryReply {
  type: 'AppendEntryReply';
  term: number;
  success: boolean;
  ackIndex: number;
  conflictIndex: number;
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

  registerRequestHandler(requestHandler: (data: Buffer) => Promise<Buffer>) {
    const server = net.createServer((socket) => {
      socket.on('data', (data) => {
        (async () => {
          console.log(JSON.parse(data.toString()));
          socket.write(await requestHandler(data));
        })().catch(console.error);
      });
    });

    server.listen(this.address.port);
  }

  sendData(data: Buffer, replyHandler: (data: Buffer, from: Address) => void) {
    const client = net.createConnection({ host: this.address.ip, port: this.address.port }, () => {
      client.write(data);
    });

    client.on('data', (data) => {
      console.log(JSON.parse(data.toString()));
      replyHandler(data, { ip: this.address.ip, port: this.address.port });
      client.end();
    });

    client.on('error', (err) => {
      console.log(err);
    });
  }
}

interface ReplicationEntry {
  term: number;
  command: Log;
}

class ReplicationNode {
  db: Database;
  self: NetworkNode;
  role: Role = Role.Follower;
  votedFor?: Address;
  votesReceived: number = 0;
  peers: NetworkNode[];
  log: ReplicationEntry[] = []; // TODO: integrate with SimpleDBMS
  sentIndex: number[] = []; // logs sent to each peer (defaults to all)
  ackIndex: number[] = []; // only those explicitely acked
  electionTimeout?: NodeJS.Timeout;
  heartbeatInterval?: NodeJS.Timeout;
  lastCommitIndex: number = -1;

  constructor(self: NetworkNode, peers: NetworkNode[], db: Database) {
    // TODO: read state from filesystem

    this.db = db;
    this.self = self;
    this.peers = peers;
    this.resetElectionTimer();
    this.self.registerRequestHandler((data) => this.requestHandler(data));
    this.sentIndex = Array<number>(peers.length).fill(this.log.length - 1);
    this.ackIndex = Array<number>(peers.length).fill(-1);
  }

  async getTerm() {
    return this.db.getCurrentTerm();
  }

  async setTerm(term: number) {
    return this.db.setTerm(term);
  }

  async getLastLogIndex() {
    return (await this.db.getReplicationLogLength()) - 1;
  }

  getLogTerm(index: number) {
    return this.log[index]?.term || -1;
  }

  async getLastLogTerm() {
    return this.getLogTerm(await this.getLastLogIndex());
  }

  getPeerIndex(address: Address) {
    return this.peers.findIndex((peer) => peer.address.ip === address.ip && peer.address.port === address.port);
  }

  resetElectionTimer() {
    this.clearElectionTimer();
    this.electionTimeout = setTimeout(
      () => {
        (async () => await this.startElection())().catch(console.error);
      },
      5000 + Math.random() * 500,
    );
  }

  clearElectionTimer() {
    if (this.electionTimeout) clearTimeout(this.electionTimeout);
  }

  setHeartbeatInterval() {
    this.heartbeatInterval = setInterval(() => {
      (async () => this.sendHeartbeat())().catch(console.error);
    }, 1000);
  }

  clearHeartbeatInterval() {
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
  }

  async startElection() {
    assert(this.role !== Role.Leader);
    this.resetElectionTimer();
    this.role = Role.Candidate;
    await this.setTerm((await this.getTerm()) + 1);
    this.votedFor = this.self.address;
    this.votesReceived = 1;
    await this.requestVote();
  }

  async requestHandler(data: Buffer): Promise<Buffer> {
    const request: Request = JSON.parse(data.toString()) as Request;
    const result: Reply =
      request.type === 'AppendEntry' ? await this.processAppendEntry(request) : await this.processRequestVote(request);
    return Buffer.from(JSON.stringify(result));
  }

  async requestVote() {
    const request: RequestVote = {
      type: 'RequestVote',
      term: await this.getTerm(),
      candidate: this.self.address,
      lastLogIndex: await this.getLastLogIndex(),
      lastLogTerm: await this.getLastLogTerm(),
    };

    for (const peer of this.peers) {
      peer.sendData(Buffer.from(JSON.stringify(request)), (data, from) => {
        (async () => {
          await this.processRequestVoteReply(data, from);
        })().catch(console.error);
      });
    }
  }

  async appendEntry() {
    for (const peer of this.peers) {
      const prefixLogIndex = this.sentIndex[this.peers.indexOf(peer)];
      const prefixLogTerm = this.getLogTerm(prefixLogIndex);

      const request: AppendEntry = {
        type: 'AppendEntry',
        term: await this.getTerm(),
        leader: this.self.address,
        prefixLogIndex: prefixLogIndex,
        prefixLogTerm: prefixLogTerm,
        commitIndex: this.lastCommitIndex,
        suffixLog: this.log.slice(prefixLogIndex + 1),
      };
      peer.sendData(Buffer.from(JSON.stringify(request)), (data, from) => {
        (async () => {
          await this.processAppendEntryReply(data, from);
        })().catch(console.error);
      });
    }
  }

  async processRequestVote(request: RequestVote): Promise<RequestVoteReply> {
    const termOk = request.term > (await this.getTerm());
    const logOk =
      request.lastLogTerm > (await this.getLastLogTerm()) ||
      (request.lastLogTerm === (await this.getLastLogTerm()) && request.lastLogIndex >= (await this.getLastLogIndex()));

    if (termOk && logOk) {
      await this.setTerm(request.term);
      this.role = Role.Follower;
      this.votedFor = request.candidate;
      this.clearElectionTimer();
      return { type: 'RequestVoteReply', term: request.term, voteGranted: true };
    }

    return { type: 'RequestVoteReply', term: request.term, voteGranted: false };
  }

  async processAppendEntry(request: AppendEntry): Promise<AppendEntryReply> {
    if (request.term < (await this.getTerm()))
      return {
        type: 'AppendEntryReply',
        term: await this.getTerm(),
        success: false,
        ackIndex: -1,
        conflictIndex: -1,
      };

    await this.setTerm(request.term);
    this.role = Role.Follower;

    if ((await this.getLastLogIndex()) < request.prefixLogIndex) {
      return {
        type: 'AppendEntryReply',
        term: await this.getTerm(),
        success: false,
        ackIndex: await this.getLastLogIndex(),
        conflictIndex: (await this.getLastLogIndex()) + 1,
      };
    }

    if (this.getLogTerm(request.prefixLogIndex) !== request.prefixLogTerm) {
      let conflictIndex = request.prefixLogIndex;
      const conflictTerm = this.getLogTerm(conflictIndex);
      while (conflictIndex >= 0 && this.getLogTerm(conflictIndex) === conflictTerm) {
        conflictIndex--;
      }
      conflictIndex++;

      return {
        type: 'AppendEntryReply',
        term: await this.getTerm(),
        success: false,
        ackIndex: -1,
        conflictIndex: conflictIndex,
      };
    }

    // log is consistent
    this.lastCommitIndex = request.commitIndex;

    await this.db.rollback(request.prefixLogIndex);
    await this.db.executeRedo(request.suffixLog.map((entry) => entry.command));
    // todo: write term on disk

    //this.log = this.log.slice(0, request.prefixLogIndex + 1).concat(request.suffixLog);

    this.clearHeartbeatInterval();
    this.resetElectionTimer();

    return {
      type: 'AppendEntryReply',
      term: await this.getTerm(),
      success: true,
      ackIndex: await this.getLastLogIndex(),
      conflictIndex: -1,
    };
  }

  async processRequestVoteReply(data: Buffer, _from: Address) {
    const reply: Reply = JSON.parse(data.toString()) as Reply;
    if (reply.type !== 'RequestVoteReply') return;
    if (this.role !== Role.Candidate) return;
    if (reply.term !== (await this.getTerm())) return;

    if (reply.voteGranted) this.votesReceived++;
    if (this.votesReceived > (this.peers.length + 1) / 2) await this.becomeLeader();
  }

  async processAppendEntryReply(data: Buffer, from: Address) {
    const reply: Reply = JSON.parse(data.toString()) as Reply;
    if (this.role !== Role.Leader) return;
    if (reply.type !== 'AppendEntryReply') return;
    if (reply.term > (await this.getTerm())) {
      await this.setTerm(reply.term);
      this.role = Role.Follower;
      this.resetElectionTimer();
      this.clearHeartbeatInterval();
      return;
    }

    if (reply.success) {
      console.log(this.getPeerIndex(from));
      this.ackIndex[this.getPeerIndex(from)] = reply.ackIndex;
      this.sentIndex[this.getPeerIndex(from)] = reply.ackIndex;
      console.log(this.ackIndex);
      console.log(this.sentIndex);

      // check what can be committed (todo: commit logic)
      this.lastCommitIndex = Math.max(
        this.lastCommitIndex,
        [...this.ackIndex].sort((a, b) => a - b)[Math.floor(this.peers.length / 2)],
      );
    } else {
      this.sentIndex[this.getPeerIndex(from)] = reply.conflictIndex - 1;
    }
  }

  async becomeLeader() {
    this.role = Role.Leader;
    this.sentIndex = Array<number>(this.peers.length).fill(await this.getLastLogIndex());
    this.ackIndex = Array<number>(this.peers.length).fill(-1);
    this.clearElectionTimer();
    await this.sendHeartbeat();
    this.setHeartbeatInterval();
  }

  async sendHeartbeat() {
    await this.appendEntry();
  }
}

const networkNodes = [
  new NetworkNode('127.0.0.1', 3535),
  new NetworkNode('127.0.0.1', 3536),
  new NetworkNode('127.0.0.1', 3537),
];

const networkMe = networkNodes[parseInt(process.argv[2])];

const replicationNode = new ReplicationNode(
  networkMe,
  networkNodes.filter((node) => node.address.port !== networkMe.address.port),
);

const server = net.createServer((socket) => {
  socket.on('data', (data) => {
    replicationNode.execute(data.toString());
  });
});

server.listen(networkMe.address.port + 1000);
