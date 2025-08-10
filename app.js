// Set NODE_ENV if not already set
if (!process.env.NODE_ENV) {
	process.env.NODE_ENV = 'production'
}

const express = require('express')
const http = require('http')
var cors = require('cors')
const app = express()
const bodyParser = require('body-parser')
const path = require("path")
var xss = require("xss")

var server = http.createServer(app)
// Define allowed origins
const allowedOrigins = [
	"http://localhost:3000",
	"http://localhost:8000",
	"https://lets-flow-connect.vercel.app",
	/^https:\/\/lets-flow-connect-.*-benighters-projects\.vercel\.app$/
];

var io = require('socket.io')(server, {
	cors: {
		origin: (origin, callback) => {
			// Allow requests with no origin (like mobile apps or curl requests)
			if (!origin) return callback(null, true);

			const isAllowed = allowedOrigins.some(allowedOrigin => {
				if (typeof allowedOrigin === 'string') {
					return origin === allowedOrigin;
				}
				if (allowedOrigin instanceof RegExp) {
					return allowedOrigin.test(origin);
				}
				return false;
			});

			if (isAllowed) {
				callback(null, true);
			} else {
				callback(new Error('Not allowed by CORS'));
			}
		},
		credentials: true
	}
})

// Configure CORS for production
const corsOptions = {
	origin: (origin, callback) => {
		// Allow requests with no origin (like mobile apps or curl requests)
		if (!origin) return callback(null, true);

		const isAllowed = allowedOrigins.some(allowedOrigin => {
			if (typeof allowedOrigin === 'string') {
				return origin === allowedOrigin;
			}
			if (allowedOrigin instanceof RegExp) {
				return allowedOrigin.test(origin);
			}
			return false;
		});

		if (isAllowed) {
			callback(null, true);
		} else {
			callback(new Error('Not allowed by CORS'));
		}
	},
	credentials: true
}
app.use(cors(corsOptions))
app.use(bodyParser.json())

// Health check route
app.get('/', (req, res) => {
	res.json({
		status: 'OK',
		message: 'Let\'s Flow Connect Backend is running!',
		timestamp: new Date().toISOString()
	})
})

// API health check
app.get('/health', (req, res) => {
	res.json({ status: 'healthy', service: 'lets-flow-connect-backend' })
})

if(process.env.NODE_ENV==='production'){
	app.use(express.static(__dirname+"/build"))
	app.get("*", (req, res) => {
		res.sendFile(path.join(__dirname+"/build/index.html"))
	})
}
app.set('port', (process.env.PORT || 4001))

sanitizeString = (str) => {
	return xss(str)
}

connections = {}
messages = {}
timeOnline = {}

// Store user information
let users = {}

io.on('connection', (socket) => {

	socket.on('join-call', (path, username) => {
		if(connections[path] === undefined){
			connections[path] = []
		}
		connections[path].push(socket.id)

		// Store user info with better validation
		const finalUsername = username && username.trim() !== ''
			? username.trim()
			: `User ${socket.id.substring(0, 6)}`

		users[socket.id] = {
			username: finalUsername,
			socketId: socket.id,
			joinedAt: new Date(),
			room: path
		}

		timeOnline[socket.id] = new Date()

		console.log('User joined:', {
			socketId: socket.id,
			username: finalUsername,
			room: path,
			totalInRoom: connections[path].length
		})

		// Send user info to all participants with enhanced logging
		for(let a = 0; a < connections[path].length; ++a){
			console.log('Sending user-joined to:', connections[path][a], 'with users:', users)
			io.to(connections[path][a]).emit("user-joined", socket.id, connections[path], users)
		}

		// Send existing messages to new user
		if(messages[path] !== undefined){
			for(let a = 0; a < messages[path].length; ++a){
				io.to(socket.id).emit("chat-message", messages[path][a]['data'],
					messages[path][a]['sender'], messages[path][a]['socket-id-sender'])
			}
		}

		console.log('Room state:', {
			path: path,
			connections: connections[path],
			users: Object.keys(users).map(id => ({ id, username: users[id].username }))
		})
	})

	socket.on('signal', (toId, message) => {
		io.to(toId).emit('signal', socket.id, message)
	})

	socket.on('chat-message', (data, sender) => {
		data = sanitizeString(data)
		sender = sanitizeString(sender)

		var key
		var ok = false
		for (const [k, v] of Object.entries(connections)) {
			for(let a = 0; a < v.length; ++a){
				if(v[a] === socket.id){
					key = k
					ok = true
				}
			}
		}

		if(ok === true){
			if(messages[key] === undefined){
				messages[key] = []
			}
			messages[key].push({"sender": sender, "data": data, "socket-id-sender": socket.id})
			console.log("message", key, ":", sender, data)

			for(let a = 0; a < connections[key].length; ++a){
				io.to(connections[key][a]).emit("chat-message", data, sender, socket.id)
			}
		}
	})

	socket.on('disconnect', () => {
		var diffTime = Math.abs(timeOnline[socket.id] - new Date())
		var key
		for (const [k, v] of JSON.parse(JSON.stringify(Object.entries(connections)))) {
			for(let a = 0; a < v.length; ++a){
				if(v[a] === socket.id){
					key = k

					for(let a = 0; a < connections[key].length; ++a){
						io.to(connections[key][a]).emit("user-left", socket.id)
					}

					var index = connections[key].indexOf(socket.id)
					connections[key].splice(index, 1)

					// Clean up user info
					delete users[socket.id]

					console.log(key, socket.id, Math.ceil(diffTime / 1000))

					if(connections[key].length === 0){
						delete connections[key]
					}
				}
			}
		}
	})
})

server.listen(app.get('port'), () => {
	console.log("listening on", app.get('port'))
})