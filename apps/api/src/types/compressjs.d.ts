declare module 'compressjs/lib/bzip2' {
  const Bzip2: {
    compressFile(bytes: number[]): number[]
    decompressFile(bytes: number[]): number[]
  }
  export default Bzip2
}
