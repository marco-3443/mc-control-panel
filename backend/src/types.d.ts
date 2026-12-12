declare module 'pidusage' {
  export interface Status {
    cpu: number;
    memory: number;
    ppid: number;
    pid: number;
    ctime: number;
    elapsed: number;
    timestamp: number;
  }
  export default function pidusage(pid: number): Promise<Status>;
}
