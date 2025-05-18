// @author Petar Vitorac
// @date 2025-05-06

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

export class NetworkNode {
  address: Address;
  debug: boolean;

  constructor(ip: string, port: number, debug?: boolean) {
    this.address = { ip: ip, port: port };
    this.debug = debug || false;
  }

  registerRequestHandler(requestHandler: (data: Buffer) => Promise<Buffer>) {
    console.log('listening on ' + this.address.ip + ':' + this.address.port);
    let clientConnected = false;
    const server = net.createServer((socket) => {
      if (clientConnected) {
        socket.destroy();
        return;
      }

      clientConnected = true;

      socket.on('data', (data) => {
        (async () => {
          if (this.debug) {
            console.log('RECV');
            console.log(data.toString().slice(0, 200));
          }
          const reply = await requestHandler(data);
          if (this.debug) {
            console.log('SEND REPL');
            console.log(reply.toString().slice(0, 200));
          }
          socket.write(reply);
        })().catch(console.error);
      });

      socket.on('error', () => {
        clientConnected = false;
      });

      socket.on('end', () => {
        clientConnected = false;
      });
    });

    server.listen(this.address.port);
  }

  sendData(data: Buffer, replyHandler: (data: Buffer, from: Address) => void) {
    if (this.debug) {
      console.log('SEND');
      console.log(data.toString().slice(0, 200));
    }
    const client = net.createConnection({ host: this.address.ip, port: this.address.port }, () => {
      client.write(data);
    });

    client.on('data', (data) => {
      if (this.debug) {
        console.log('RECV REPL');
        console.log(data.toString().slice(0, 200));
      }
      replyHandler(data, { ip: this.address.ip, port: this.address.port });
      client.end();
    });

    client.on('error', (err) => {
      console.log(err);
    });
  }
}

export interface ReplicationEntry {
  term: number;
  command: Log;
}

export class ReplicationNode {
  db: Database;
  self: NetworkNode;
  role: Role = Role.Follower;
  votedFor?: Address;
  votesReceived: number = 0;
  peers: NetworkNode[];
  sentIndex: number[] = []; // logs sent to each peer (defaults to all)
  ackIndex: number[] = []; // only those explicitely acked
  electionTimeout?: NodeJS.Timeout;
  heartbeatInterval?: NodeJS.Timeout;
  lastCommitIndex: number = -1;
  leader?: Address;

  constructor(self: NetworkNode, peers: NetworkNode[], db: Database) {
    this.db = db;
    this.self = self;
    this.peers = peers;
    this.resetElectionTimer();
    this.self.registerRequestHandler((data) => this.requestHandler(data));
    this.sentIndex = Array<number>(peers.length).fill(-1);
    this.ackIndex = Array<number>(peers.length).fill(-1);
  }

  isLeader() {
    return this.role === Role.Leader;
  }

  getLeader() {
    return this.leader !== undefined ? `${this.leader.ip}:${this.leader.port}` : 'Unknown';
  }

  private async getTerm() {
    return await this.db.getCurrentTerm();
  }

  private async setTerm(term: number) {
    return await this.db.setTerm(term);
  }

  private getLastLogIndex() {
    return this.db.getReplicationLogLength() - 1;
  }

  private async getLastLogTerm() {
    const lastLogIndex = this.getLastLogIndex();
    if (lastLogIndex === -1) return -1;
    return await this.db.getLogTerm(lastLogIndex);
  }

  private getPeerIndex(address: Address) {
    return this.peers.findIndex((peer) => peer.address.ip === address.ip && peer.address.port === address.port);
  }

  private resetElectionTimer() {
    this.clearElectionTimer();
    this.electionTimeout = setTimeout(
      () => {
        (async () => await this.startElection())().catch(console.error);
      },
      5000 + Math.random() * 500,
    );
  }

  private clearElectionTimer() {
    if (this.electionTimeout) clearTimeout(this.electionTimeout);
  }

  private setHeartbeatInterval() {
    this.clearHeartbeatInterval();
    this.heartbeatInterval = setInterval(() => {
      (async () => this.sendHeartbeat())().catch(console.error);
    }, 1000);
  }

  private clearHeartbeatInterval() {
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
  }

  private async startElection() {
    assert(this.role !== Role.Leader);
    this.resetElectionTimer();
    this.role = Role.Candidate;
    await this.setTerm((await this.getTerm()) + 1);
    this.votedFor = this.self.address;
    this.votesReceived = 1;
    await this.requestVote();
  }

  private async requestHandler(data: Buffer): Promise<Buffer> {
    const request: Request = JSON.parse(data.toString()) as Request;
    const result: Reply =
      request.type === 'AppendEntry' ? await this.processAppendEntry(request) : await this.processRequestVote(request);
    return Buffer.from(JSON.stringify(result));
  }

  private async requestVote() {
    const request: RequestVote = {
      type: 'RequestVote',
      term: await this.getTerm(),
      candidate: this.self.address,
      lastLogIndex: this.getLastLogIndex(),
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

  private async appendEntry() {
    for (const peer of this.peers) {
      const prefixLogIndex = this.sentIndex[this.peers.indexOf(peer)];
      const prefixLogTerm = prefixLogIndex === -1 ? -1 : await this.db.getLogTerm(prefixLogIndex);

      const request: AppendEntry = {
        type: 'AppendEntry',
        term: await this.getTerm(),
        leader: this.self.address,
        prefixLogIndex: prefixLogIndex,
        prefixLogTerm: prefixLogTerm,
        commitIndex: this.lastCommitIndex,
        suffixLog: await this.db.getSuffixLog(prefixLogIndex + 1),
      };
      peer.sendData(Buffer.from(JSON.stringify(request)), (data, from) => {
        (async () => {
          await this.processAppendEntryReply(data, from);
        })().catch(console.error);
      });
    }
  }

  private async processRequestVote(request: RequestVote): Promise<RequestVoteReply> {
    const termOk = request.term > (await this.getTerm());
    const logOk =
      request.lastLogTerm > (await this.getLastLogTerm()) ||
      (request.lastLogTerm === (await this.getLastLogTerm()) && request.lastLogIndex >= this.getLastLogIndex());

    if (termOk && logOk) {
      await this.setTerm(request.term);
      this.role = Role.Follower;
      this.votedFor = request.candidate;
      this.clearElectionTimer();
      return { type: 'RequestVoteReply', term: request.term, voteGranted: true };
    }

    return { type: 'RequestVoteReply', term: request.term, voteGranted: false };
  }

  private async processAppendEntry(request: AppendEntry): Promise<AppendEntryReply> {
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

    this.clearHeartbeatInterval();
    this.resetElectionTimer();

    if (this.getLastLogIndex() < request.prefixLogIndex) {
      return {
        type: 'AppendEntryReply',
        term: await this.getTerm(),
        success: false,
        ackIndex: this.getLastLogIndex(),
        conflictIndex: this.getLastLogIndex() + 1,
      };
    }

    if (
      (request.prefixLogIndex === -1 ? -1 : await this.db.getLogTerm(request.prefixLogIndex)) !== request.prefixLogTerm
    ) {
      let conflictIndex = request.prefixLogIndex;
      const conflictTerm = await this.db.getLogTerm(conflictIndex);
      while (conflictIndex >= 0 && (await this.db.getLogTerm(conflictIndex)) === conflictTerm) {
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
    await this.db.executeRedo(request.suffixLog);

    this.leader = request.leader;

    return {
      type: 'AppendEntryReply',
      term: await this.getTerm(),
      success: true,
      ackIndex: this.getLastLogIndex(),
      conflictIndex: -1,
    };
  }

  private async processRequestVoteReply(data: Buffer, _from: Address) {
    const reply: Reply = JSON.parse(data.toString()) as Reply;
    if (reply.type !== 'RequestVoteReply') return;
    if (this.role !== Role.Candidate) return;
    if (reply.term !== (await this.getTerm())) return;

    if (reply.voteGranted) this.votesReceived++;
    if (this.votesReceived > (this.peers.length + 1) / 2) await this.becomeLeader();
  }

  private async processAppendEntryReply(data: Buffer, from: Address) {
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
      this.ackIndex[this.getPeerIndex(from)] = reply.ackIndex;
      this.sentIndex[this.getPeerIndex(from)] = reply.ackIndex;

      // check what can be committed
      this.lastCommitIndex = Math.max(
        this.lastCommitIndex,
        [...this.ackIndex].sort((a, b) => a - b)[Math.floor(this.peers.length / 2)],
      );
    } else {
      this.sentIndex[this.getPeerIndex(from)] = reply.conflictIndex - 1;
    }
  }

  private async becomeLeader() {
    this.role = Role.Leader;
    this.leader = this.self.address;
    this.sentIndex = Array<number>(this.peers.length).fill(this.getLastLogIndex());
    this.ackIndex = Array<number>(this.peers.length).fill(-1);
    this.clearElectionTimer();
    await this.sendHeartbeat();
    this.setHeartbeatInterval();
  }

  private async sendHeartbeat() {
    await this.appendEntry();
  }
}
