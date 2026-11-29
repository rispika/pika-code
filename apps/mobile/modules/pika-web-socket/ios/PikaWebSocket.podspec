Pod::Spec.new do |s|
  s.name = 'PikaWebSocket'
  s.version = '1.0.0'
  s.summary = 'WebSocket client with permessage-deflate for Pika Code mobile.'
  s.description = 'React Native ships SocketRocket on iOS, which never negotiates compression. This module dials the Pika server through URLSessionWebSocketTask, which offers permessage-deflate on its own.'
  s.author = 'Pika Tools'
  s.homepage = 'https://pikacode.com'
  s.platform = :ios, '18.0'
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
end
