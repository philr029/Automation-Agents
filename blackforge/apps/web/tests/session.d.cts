declare const s: { LOCAL: string; BASE: string; totp(secret: string, t?: number): string; open(o?: object): Promise<any>; signIn(...a: any[]): Promise<void> };
export = s;
