declare const createModule: (options: { locateFile(path: string): string }) => Promise<unknown>;
export default createModule;
