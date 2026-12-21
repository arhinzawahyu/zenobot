# Node 22.13+ is required (built-in node:sqlite)
FROM node:22-slim

# Set working directory
WORKDIR /app

# Copy dependency manifests first for better layer caching
COPY package*.json ./

# The postinstall step applies the small Baileys decrypt fix, so its files
# must exist before `npm install` runs.
COPY scripts ./scripts
COPY patches ./patches

# Install only production dependencies
# Using npm install instead of npm ci to resolve Linux-specific binaries
RUN npm install --omit=dev

# Copy the rest of your bot code
COPY . .

# Create directories for persistent data (session, state, vault)
RUN mkdir -p /app/instances

# The WhatsApp login (session), settings and state live in instances/ — mount it as a volume
VOLUME ["/app/instances"]

# Keep RSS small: fewer glibc malloc arenas, return freed memory early
ENV MALLOC_ARENA_MAX=2
ENV MALLOC_TRIM_THRESHOLD_=131072

# Optional: connect with a Session ID from your ZenoBot session site instead of pairing again
ENV SESSION_ID=""
ENV SESSION_API=""

# Start through the launcher: it resumes linked sessions, or pairs with
#   docker run ... zenobot node index.js --phone=923001234567
CMD ["node", "index.js"]
