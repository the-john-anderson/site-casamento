const TIME_ZONE = 'America/Sao_Paulo';
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE });
const TIME = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
});
const DATE = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
});
const DAY_MS = 86_400_000;

/** Prazo do Pix no horário de Brasília, que é o do banco. `null` se já passou. */
export function pixDeadline(expiresAt: string, now: number): string | null {
  const deadline = Date.parse(expiresAt);
  if (deadline <= now) {
    return null;
  }
  const day = DAY.format(deadline);
  const time = TIME.format(deadline);
  if (day === DAY.format(now)) {
    return `hoje, às ${time}`;
  }
  const date = DATE.format(deadline);
  return day === DAY.format(now + DAY_MS) ? `amanhã (${date}), às ${time}` : `${date}, às ${time}`;
}
