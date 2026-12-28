/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  turbopack: { root: import.meta.dirname }, // the bot in the folder above has its own lockfile
}

export default nextConfig
