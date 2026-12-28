// Customer address data will be added when the customer and address files are provided.
const CLIENTS = {
  '101': { name: 'علی', address: 'مشهد', region: 'شمال' },
};
export function findClient(code) {
  return CLIENTS[String(code || '').trim()] || null;
}