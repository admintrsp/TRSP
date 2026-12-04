export const retryKeyPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i

export function confirmedReceipt(data, key) {
  const app = data?.application
  return data?.success === true && retryKeyPattern.test(key) && data.submissionKey === key &&
    typeof app?.id === 'string' && retryKeyPattern.test(app.id) &&
    typeof app.applicationNumber === 'string' && /^APP-[0-9]{4}$/.test(app.applicationNumber) &&
    typeof app.submittedAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(app.submittedAt) &&
    Number.isFinite(Date.parse(app.submittedAt))
}
