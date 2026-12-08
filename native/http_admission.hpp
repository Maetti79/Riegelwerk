#pragma once
#include <boost/asio.hpp>
#include <algorithm>
#include <array>
#include <atomic>
#include <functional>
#include <deque>
#include <map>
#include <memory>

namespace rgl {
// Only the listener's event loop touches these queues. Waiting sockets consume
// neither a worker nor TLS state. The lease covers every request and upgrade.
class HttpAdmission {
  using Socket = boost::asio::ip::tcp::socket;
  using Timer = boost::asio::steady_timer;
  struct Pending {
    Socket socket;
    Timer timer;
  };
  struct Peer {
    unsigned active = 0;
    std::shared_ptr<std::atomic_bool> waiting = std::make_shared<std::atomic_bool>(false);
    std::deque<std::shared_ptr<Pending>> queue;
  };
public:
  struct Lease {
    HttpAdmission &owner;
    std::string peer;
    std::shared_ptr<std::atomic_bool> waiting;
    ~Lease() {
      boost::asio::post(owner.io, [&gate = owner, address = peer] { gate.release(address); });
    }
  };
  using Start = std::function<void(Socket, std::shared_ptr<Lease>)>;

private:
  boost::asio::io_context &io;
  const bool tls;
  Start start;
  std::map<std::string, Peer> peers;
  unsigned open = 0;
  static constexpr unsigned maxOpen = 128, activePerPeer = 5;
  // Allow a fresh browser context to queue its parallel downloads before TLS.
  static constexpr unsigned pendingPerPeer = 6;

  void reject(Socket &socket, bool busy) const {
    // An unnegotiated TLS socket cannot carry an HTTP status.
    if (tls) return;
    boost::system::error_code ec;
    socket.non_blocking(true, ec);
    if (ec) return;
    std::string_view message = busy ? "HTTP/1.1 503 Service Unavailable\r\n" :
                                      "HTTP/1.1 429 Too Many Requests\r\n";
    constexpr std::string_view headers = "Retry-After: 1\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
    std::array<boost::asio::const_buffer, 2> data{boost::asio::buffer(message), boost::asio::buffer(headers)};
    socket.send(data, 0, ec);
  }
  void admit(Socket socket, const std::string &address, Peer &peer) {
    ++peer.active;
    start(std::move(socket), std::make_shared<Lease>(*this, address, peer.waiting));
  }
  void release(const std::string &address) {
    auto it = peers.find(address);
    auto &peer = it->second;
    --open;
    --peer.active;
    if (!peer.queue.empty()) {
      auto next = peer.queue.front();
      peer.queue.pop_front();
      peer.waiting->store(!peer.queue.empty());
      next->timer.cancel();
      admit(std::move(next->socket), address, peer);
    } else if (!peer.active) {
      peers.erase(it);
    }
  }

public:
  HttpAdmission(boost::asio::io_context &io, bool tls, Start start)
      : io(io), tls(tls), start(std::move(start)) {}
  void accept(Socket socket) {
    boost::system::error_code ec;
    auto endpoint = socket.remote_endpoint(ec);
    if (ec) return;
    if (open == maxOpen) return reject(socket, true);
    auto address = endpoint.address().to_string();
    auto &peer = peers[address];
    if (peer.queue.size() == pendingPerPeer) return reject(socket, false);
    ++open;
    if (peer.active < activePerPeer) return admit(std::move(socket), address, peer);
    auto p = std::make_shared<Pending>(Pending{std::move(socket), Timer(io, std::chrono::seconds(2))});
    peer.queue.push_back(p);
    peer.waiting->store(true);
    p->timer.async_wait([this, address, p](auto ec) {
      if (ec) return;
      auto it = peers.find(address);
      if (it == peers.end()) return;
      auto &peer = it->second;
      auto pos = std::find(peer.queue.begin(), peer.queue.end(), p);
      if (pos == peer.queue.end()) return;
      peer.queue.erase(pos);
      peer.waiting->store(!peer.queue.empty());
      --open;
      reject(p->socket, false);
    });
  }
};
} // namespace rgl
