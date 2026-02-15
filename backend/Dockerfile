# Use Node.js LTS (Long Term Support)
FROM node:18-alpine

# Set working directory
WORKDIR /app

# Copy package files first (better caching)
COPY package*.json ./

# Install dependencies
RUN npm install --production

# Copy source code
COPY . .

# Set environment to production
ENV NODE_ENV=production

# Expose the port (though we might just use the worker directly)
EXPOSE 3001

# Start the application
CMD ["npm", "start"]
