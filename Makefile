CXX ?= c++
CPPFLAGS += -DBOOST_ERROR_CODE_HEADER_ONLY $(shell pkg-config --cflags libcurl libxml-2.0)
CXXFLAGS ?= -O2
CXXFLAGS += -std=c++20 -pthread -MMD -MP
LDLIBS ?= -lsqlite3 -larchive -lcurl -lxml2 -lssl -lcrypto -largon2 -lcairo -lfido2 -lz -lbrotlienc -pthread
SRC := $(wildcard native/*.cpp)
OBJ := $(SRC:native/%.cpp=build/native/%.o)

.PHONY: all test native-test conformance package clean
all: build/wa

build/wa: $(OBJ)
	$(CXX) $(LDFLAGS) -o $@ $^ $(LDLIBS)

build/native/%.o: native/%.cpp
	@mkdir -p $(@D)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) -c $< -o $@

native-test test: build/wa
	python3 native/tests.py
	python3 native/test_storefront.py
	python3 native/test_admin.py
	python3 native/test_seo.py
	python3 native/test_actions.py
	python3 native/test_services.py

conformance: build/wa
	node conformance/check.mjs

package: build/wa
	tar -czf build/webassembler-linux-x86_64.tar.gz build/wa shop public framework/components.rgl framework/client.js framework/busy.js framework/ajax.js framework/router.mjs framework/i18n.mjs examples/catalog docs LICENSE deploy/webassembler.service

clean:
	rm -rf build/native build/wa

-include $(OBJ:.o=.d)
