/** What a customer sees of a message sent to them. Delivery channels and provider details stay internal. */
export type MyNotification = {
  id: string
  template_code: string
  milestone?: string
  state: string
  sent?: string
  read_at?: string
}
export const MY_NOTIFICATIONS_LISTING = 'my-notifications'
/** Only messages that reached the customer in the app are shown: sent, or already read. */
export const VISIBLE_CHANNEL = 'in_app'
export const VISIBLE_STATES = ['sent', 'read']
