#include "storefront.hpp"
#include "sql.hpp"
#include "vault.hpp"
#include <algorithm>
#include <array>
#include <chrono>
#include <cstdlib>
#include <ctime>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>

using namespace rgl;
namespace {
std::string digits(int value,int width) {
  std::ostringstream s;
  s << std::setfill('0') << std::setw(width) << value;
  return s.str();
}
std::string day(int age, int hour) {
  const auto today=std::chrono::floor<std::chrono::days>(std::chrono::system_clock::now());
  const auto time=std::chrono::system_clock::to_time_t(today - std::chrono::days(age));
  std::tm date{};
  gmtime_r(&time,&date);
  std::ostringstream s;
  s << std::put_time(&date,"%Y-%m-%d") << 'T' << digits(hour,2) << ":04:00.000Z";
  return s.str();
}
std::vector<Json> catalog(Connection &c,int count) {
  std::vector<Json> products;
  {Query q(c.db,"SELECT data FROM records WHERE collection='products' ORDER BY json_extract(data,'$.rank'),id");
   while(q.row()) products.push_back(Json::parse(q.text(0)));}
  if(products.size()!=6) throw std::runtime_error("Use an empty seeded shop");
  for(int rank=6;rank<count;++rank) {
    auto p=products.at(rank%6);
    auto suffix=digits(rank+1,3);
    p["id"]=p.at("id").get<std::string>()+"-"+suffix;
    p["name"]=p.at("name").get<std::string>()+" Edition "+suffix;
    p["rank"]=rank;
    p["price"]=p.at("price").get<int>() + (rank%19)*75;
    Query(c.db,"INSERT INTO records(collection,id,data) VALUES('products',?,?)",{p.at("id"),p.dump()}).row();
    products.push_back(p);
  }
  return products;
}
}
int main(int argc,char **argv) {
  if(argc!=5){std::cerr << "seed MANIFEST NEW_FIXTURE PRODUCTS BUYERS\n";return 2;}
  try {
    fs::path directory=fs::canonical(argv[2]);
    int count=std::stoi(argv[3]),buyers=std::stoi(argv[4]);
    if(count<6 || count>250 || buyers<1 || buyers>2000 || fs::exists(directory/"state"/"rgl.sqlite"))
      throw std::runtime_error("Use a new fixture with 6–250 products and 1–2,000 buyers");
    setenv("RGL_KEY_DIR",(directory/"keys").c_str(),1);
    Vault::initialize(directory/"keys",false);
    App app(argv[1],directory/"state");
    Connection c(directory/"state"/"rgl.sqlite");
    auto products=catalog(c,count);
    std::array<std::string,8> first={"Emil","Karla","Lina","Jonas","Mara","Nils","Luca","Anna"};
    std::array<std::string,8> last={"Berger","Vogel","Fischer","Weber","Krüger","Klein","Zimmermann","Roth"};
    Json all=Json::object();
    Json byDay=Json::object();
    for(int i=1;i<=buyers;++i) {
      auto label=digits(i,4);
      std::string id=randomHex(16), email="buyer"+label+"@shop.example.test";
      std::string name=first[(i-1)%8]+" "+last[((i-1)/8)%8]+" "+label;
      const auto encrypted=app.vault->seal("formwerk/account/"+id+"/contact/v1",{{"name",name},{"email",email}});
      Query(c.db,"INSERT INTO customer_accounts(id,email_index,password_hash,contact,admin) VALUES(?,?,'!',?,0)",
            {id,app.vault->index("formwerk.account.email.v1",email),encrypted.dump()}).row();
      Query(c.db,"INSERT INTO shop_events(owner,name,detail) VALUES(?,'account.registered','{}')",{"u:"+id}).row();
      CustomerSession buyer{"","u:"+id,id,email,name,false,false};
      auto invoke = [&](const std::string &action, const Json &args) {
        return app.shop->action(buyer,action,args).at("value");
      };
      int expected=0;
      const size_t lines=1+(i-1)%3;
      for(size_t j=0;j<lines;++j) {
        const auto &p=products[(i-1+7*j)%products.size()];
        const int qty=1+(i+j)%3;
        invoke("cart",{{"id",p.at("id")},{"qty",qty}});
        expected+=p.at("price").get<int>()*qty;
      }
      const auto key="00000000-0000-4000-8000-"+digits(i,12);
      Json input={{"name",name},{"email",email},{"street","Beispielweg "+std::to_string(1+i%89)},
        {"postal",digits(41000+(i%999),5)},{"city","Teststadt"},{"country","DE"},{"terms",true},{"key",key}};
      auto receipt=invoke("checkout",input).at("id").get<std::string>();
      const int age=(i-1)%90;
      const auto created=day(age, (i%24));
      const std::string status=(i%7==0)?"new":(i%7<3?"prepared":"complete");
      Query(c.db,"UPDATE purchases SET status=?,created=? WHERE id=?",{status,created,receipt}).row();
      Query q(c.db,"SELECT detail FROM purchases WHERE id=?",{receipt});
      if(!q.row()) throw std::runtime_error("Missing native checkout");
      auto stored=app.vault->open("formwerk/order/"+receipt+"/detail/v1",Json::parse(q.text(0)));
      if(stored.at("total")!=expected || stored.at("items").size()!=lines || stored.at("name")!=name)
        throw std::runtime_error("Checkout differs from fixture truth");
      auto &k=all[status]; if(k.is_null()) k={{"orders",0},{"cents",0}};
      k["orders"]=k["orders"].get<int>()+1; k["cents"]=k["cents"].get<int64_t>()+expected;
      auto &b=byDay[created.substr(0,10)][status]; if(b.is_null()) b={{"orders",0},{"cents",0}};
      b["orders"]=b["orders"].get<int>()+1; b["cents"]=b["cents"].get<int64_t>()+expected;
    }
    app.shop->grant("buyer0001@shop.example.test");
    std::ofstream(directory/"expected.json") << Json{{"products",count},{"buyers",buyers},{"status",all},{"byDay",byDay}}.dump(2) << '\n';
    std::cout << "Created "<<count<<" active products and "<<buyers<<" encrypted purchases using Store.checkout.\n";
  } catch(const std::exception &e) {
    std::cerr << e.what() << '\n';return 1;
  }
}
