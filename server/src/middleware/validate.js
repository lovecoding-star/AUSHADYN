export function validateRequest(schemas) {
  return (req, res, next) => {
    for (const [part, schema] of Object.entries(schemas)) {
      const parsed = schema.safeParse(req[part])
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Request validation failed',
          details: parsed.error.issues.map(issue => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        })
      }
      req[part] = parsed.data
    }
    return next()
  }
}
