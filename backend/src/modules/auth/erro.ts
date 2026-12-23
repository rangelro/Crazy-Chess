export class ErroAuth extends Error {
  constructor(readonly status: number, mensagem: string, readonly codigo?: string) { super(mensagem); }
}
