module main

import viltrum

struct Message {
	message string
}

fn main() {
	mut app := viltrum.new()
	app.server_options(viltrum.Options{
		server_header: 'viltrum'
	})
	app.get('/plaintext', fn (mut c viltrum.Ctx) {
		c.text(200, 'Hello, World!')
	})
	app.get('/json', fn (mut c viltrum.Ctx) {
		c.json(200, Message{
			message: 'Hello, World!'
		})
	})
	app.listen('0.0.0.0:8080') or { panic(err) }
}
