
import 'dotenv/config'
import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import { connectDatabase, disconnectDatabase } from './config/db.js'
import { User } from './models/index.js'

async function createAdmin() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  const password = process.env.ADMIN_PASSWORD
  const fullName = process.env.ADMIN_NAME || 'Network Administrator'

  if (!email || !password || password.length < 12) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) in server/.env')
  }

  await connectDatabase()

  const existing = await User.findOne({ email })

  if (existing) {
    console.log('An account with this email already exists. No changes made.')
    return
  }

  const passwordHash = await bcrypt.hash(password, 12)

  await User.create({
    fullName,
    email,
    passwordHash,
    role: 'admin',
    facilityId: null,
    active: true,
  })

  console.log(`Admin account created successfully: ${email}`)
}

createAdmin()
  .catch(error => {
    console.error('Admin creation failed:', error.message)
    process.exitCode = 1
  })
  .finally(async () => {
    await disconnectDatabase()
  })
