CXX ?= c++
CPPFLAGS += -DBOOST_ERROR_CODE_HEADER_ONLY $(shell pkg-config --cflags libcurl libxml-2.0)
CXXFLAGS ?= -O2
CXXFLAGS += -std=c++20 -pthread -MMD -MP
LDLIBS ?= -lsqlite3 -larchive -lcurl -lxml2 -lssl -lcrypto -largon2 -lcairo -lfido2 -lz -lbrotlienc -pthread
SRC := $(wildcard native/*.cpp)
OBJ := $(SRC:native/%.cpp=build/native/%.o)

.PHONY: all test native-test conformance package clean
all: build/rgl

build/rgl: $(OBJ)
	$(CXX) $(LDFLAGS) -o $@ $^ $(LDLIBS)

build/native/%.o: native/%.cpp
	@mkdir -p $(@D)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) -c $< -o $@

build/native/stripe_fixture.o: native/stripe.cpp
	@mkdir -p $(@D)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) -DRGL_STRIPE_FIXTURE -c $< -o $@

build/rgl-stripe-test: $(filter-out build/native/stripe.o,$(OBJ)) build/native/stripe_fixture.o
	$(CXX) $(LDFLAGS) -o $@ $^ $(LDLIBS)

native-test test: build/rgl build/rgl-stripe-test
	python3 native/tests.py
	python3 native/test_storefront.py
	python3 native/test_admin.py
	python3 native/test_seo.py
	python3 native/test_actions.py
	python3 native/test_services.py
	python3 native/test_stripe.py
	python3 native/test_commerce_reports.py
	python3 native/test_merchant_checkout.py
	python3 native/test_role_matrix.py
	python3 native/test_inventory.py
	python3 native/test_content.py
	python3 native/test_email.py
	python3 native/test_http_hardening.py
	python3 native/test_api_keys.py
	python3 native/test_pages.py
	python3 native/test_tls.py
	python3 native/test_egress.py

conformance: build/rgl
	node conformance/check.mjs

package: build/rgl
	tar -czf build/riegelwerk-linux-x86_64.tar.gz build/rgl shop public framework/components.rgl framework/client.js framework/busy.js framework/ajax.js framework/router.mjs framework/i18n.mjs examples/catalog docs LICENSE deploy/riegelwerk.service deploy/egress

clean:
	rm -rf build/native build/rgl build/rgl-stripe-test

-include $(OBJ:.o=.d) build/native/stripe_fixture.d
