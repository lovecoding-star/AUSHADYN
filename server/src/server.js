import 'dotenv/config'
import app from './app.js'
import { connectDatabase, disconnectDatabase } from './config/db.js'

const port = Number(process.env.PORT || 4000)

async function start() {
  const missingConfiguration = []
  if (!process.env.MONGODB_URI) missingConfiguration.push('MONGODB_URI')
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    missingConfiguration.push('JWT_SECRET (at least 32 characters)')
  }
  if (missingConfiguration.length) {
    throw new Error(`Configure required server settings: ${missingConfiguration.join(', ')}`)
  }
  await connectDatabase()
  const server = app.listen(port, () => {
    console.log(`AUSHADYN API listening on http://127.0.0.1:${port}`)
  })

  const shutdown = () => {
    server.close(async error => {
      await disconnectDatabase()
      if (error) {
        console.error(error)
        process.exitCode = 1
      }
    })
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

start().catch(error => {
  console.error(`AUSHADYN API could not start: ${error.message}`)
  process.exitCode = 1
})
